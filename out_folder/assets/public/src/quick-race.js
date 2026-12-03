// The Quick Race screens, like the game's (Screens/QuickRace_StageSelect and _TrackSelect): the
// camera cuts straight to the sky over the beach (FrontEndCameraQuickRace, transition time 0), the
// cards pop up (card-list.js) and a footer bar with a hint springs up from below.
// - Engine class: 100, 250, 500 and 1000 HP. This web version races at 1000 HP only, so the other
//   three wear the game's lock and say so when chosen (the game's UI/Alert).
// - Track: the game's 15 tracks in its order, with the 1000 HP badge in the corner. Choosing one
//   goes on to the car select (onTrack); the track is remembered for next time.
// The cards' sizes, fonts and timings are the game's (see the numbers below).
import { CardList, shrinkToFit } from './card-list.js';
import { loadChoices, saveChoices } from './choices.js';
import { MenuScreen } from './menu-screen.js';
import { play } from './sound.js';
import { Transition } from './transition.js';

const WEB_STAGE = 3;                  // 1000 HP, the one engine class this web version runs
const FOOTER = { type: 'OffsetBounce', frequency: 3, offset: [0, 200] };

/** What both screens share: the footer's transitions, the camera cut, the list's commands. */
class QuickRaceScreen extends MenuScreen {
  constructor(element, input, background, messageBox) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    this.list = null;
    for (const part of element.querySelectorAll('.footer, .stage-badge')) {
      this.transitions.push(new Transition(part, FOOTER));
    }
  }

  enter() {
    super.enter();
    this.background.moveCamera('quickRace', 0);         // the game cuts to it
    if (!this.fitted) {
      this.fitted = true;
      shrinkToFit(this.element.querySelector('.footer-text'), 1000);   // the footer's Shrink To Fit
    }
    this.list?.show();
  }

  goOut() {
    return this.list?.hide();
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (command !== 'back' && this.list?.command(command)) return;
    super.command(command);
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen;
  }
}

export class StageSelectScreen extends QuickRaceScreen {
  /** data: quick_race.json (stages, tracks, footers). */
  constructor(element, input, background, messageBox, data) {
    super(element, input, background, messageBox);
    this.onStage = null;
    element.querySelector('.footer-text').textContent = data.footers.stages;
    // VuStageListEntity: cards 300 apart, badge above-middle, the name (font HUD_Medium) at the top
    this.list = new CardList(element.querySelector('.card-list'),
      data.stages.map((stage, i) => ({ name: stage.name, image: `assets/${stage.image}`, locked: i !== WEB_STAGE })), {
        y: 360, spacing: 300,
        touch: [-10, -210, 290, 420], back: [0, -200, 270, 400], image: [-5, -100, 290, 280],
        name: [140, -140, 0, 0], lock: [-3, -206, 285, 410],
        nameClass: 'hud-medium-font', lockImage: 'assets/ui/lock_stage_list.png',
        maxDelay: 0.2, minFrequency: 3, maxFrequency: 3,
        selected: WEB_STAGE,
        onChoose: () => {
          if (!this.ready()) return;
          this.open(() => this.onStage?.(WEB_STAGE));
        },
        onLocked: () => {
          play('alert');
          this.messageBox.open({ title: 'Coming Soon', text: 'This web version races at 1000 HP for now. The other engine classes are on their way.' });
        },
      });
  }
}

export class TrackSelectScreen extends QuickRaceScreen {
  constructor(element, input, background, messageBox, data) {
    super(element, input, background, messageBox);
    this.onTrack = null;
    this.tracks = data.tracks;
    element.querySelector('.footer-text').textContent = data.footers.tracks;
    element.querySelector('.stage-badge').src = `assets/${data.stages[WEB_STAGE].image}`;
    const last = this.tracks.findIndex((t) => t.id === loadChoices().track);
    // VuTrackListEntity: cards 400 apart, the track's picture in its frame, the name (font
    // Button, shrunk to fit 255) on the tab, and a row of dots
    this.list = new CardList(element.querySelector('.card-list'),
      this.tracks.map((track) => ({ name: track.name, image: `assets/${track.image}`, locked: false })), {
        y: 355, spacing: 400,
        touch: [0, -220, 300, 450], back: [0, -220, 300, 440], image: [-10, -145, 320, 320],
        frame: [-10, -145, 320, 320], name: [23, -172, 255, 0], lock: [-11, -223, 323, 442],
        nameClass: 'button-font', frameImage: 'assets/ui/selection_frame.png',
        maskImage: 'assets/ui/selection_mask_alpha.png', lockImage: 'assets/ui/lock_track_select.png',
        dots: { rect: [540, 240, 30, 30], spacing: 60 },
        maxDelay: 0.2, minFrequency: 3, maxFrequency: 4,
        selected: Math.max(0, last),
        onChoose: (i) => {
          if (!this.ready()) return;
          saveChoices({ track: this.tracks[i].id });
          this.open(() => this.onTrack?.(this.tracks[i]));
        },
      });
  }
}
