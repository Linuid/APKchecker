// Choose Championship: the game's Screens/SplitScreen_ChampSelect, where an online room's host
// picks its cup. As in the game the camera stays on the Quick Race screens' sky, the six cups'
// cards pop up in a row (card-list.js, VuChampListEntity: cards 350 apart around y 350, the cup's
// picture UI/SelectionIcons/ChampX in the selection frame, its name on the tab in font Button,
// shrunk to fit 262), the engine class badge sits in the corner and the footer says "Choose the
// Championship you want to play." Choosing a cup (or Back) returns to the lobby.
import { CardList, shrinkToFit } from '../card-list.js';
import { MenuScreen } from '../menu-screen.js';
import { Transition } from '../transition.js';

const FOOTER = { type: 'OffsetBounce', frequency: 3, offset: [0, 200] };

export class CupSelectScreen extends MenuScreen {
  /** cups: ui/cups.json ({ cups: [{ id, name, image, events }], strings }). */
  constructor(element, input, background, messageBox, cups) {
    super(element, input);
    this.background = background;
    this.messageBox = messageBox;
    this.cups = cups.cups;
    this.onChoose = null;           // (cup id) => ...
    for (const part of element.querySelectorAll('.footer, .stage-badge')) this.transitions.push(new Transition(part, FOOTER));
    this.footerText = element.querySelector('.footer-text');
    this.footerText.textContent = cups.strings?.footer || 'Choose the Championship you want to play.';
    // VuChampListEntity: Touch and Background Rect (0, -220, 300, 440), Image and Frame Rect
    // (0, -140, 300, 300), Name Rect (20, -170, 262, 0), Spacing 350, Dot Rect (540, 240, 30, 30)
    // 60 apart, Max Delay 0.2, Angular Frequency 3 to 4; the list at y 350
    this.list = new CardList(element.querySelector('.card-list'),
      this.cups.map((cup) => ({ name: cup.name, image: `assets/${cup.image}`, locked: false })), {
        y: 350, spacing: 350,
        touch: [0, -220, 300, 440], back: [0, -220, 300, 440], image: [0, -140, 300, 300],
        frame: [0, -140, 300, 300], name: [20, -170, 262, 0], lock: [0, -220, 300, 440],
        nameClass: 'button-font', frameImage: 'assets/ui/selection_frame.png',
        maskImage: 'assets/ui/selection_mask_alpha.png', lockImage: 'assets/ui/lock_track_select.png',
        dots: { rect: [540, 240, 30, 30], spacing: 60 },
        maxDelay: 0.2, minFrequency: 3, maxFrequency: 4,
        onChoose: (i) => {
          if (!this.ready()) return;
          const id = this.cups[i].id;
          this.open(() => this.onChoose?.(id));
        },
      });
  }

  /** Opens with the room's cup selected. */
  enter(cupId = null) {
    const i = this.cups.findIndex((cup) => cup.id === cupId);
    if (i >= 0) this.list.selected = i;
    super.enter();
    this.background.moveCamera('quickRace', 0);
    if (!this.fitted) {
      this.fitted = true;
      shrinkToFit(this.footerText, 1000);
    }
    this.list.show();
  }

  goOut() {
    return this.list.hide();
  }

  /** Straight away, without the way out (the connection lost, the room gone). */
  hide() {
    this.list.enabled = false;
    for (const card of this.list.cards) card.hidden = true;
    this.element.hidden = true;
    this.active = false;
    this.busy = false;
    this.element.classList.add('is-inactive');
  }

  command(command) {
    if (!this.active || this.busy) return;
    if (command !== 'back' && this.list.command(command)) return;
    super.command(command);
  }

  ready() {
    return super.ready() && !this.messageBox.isOpen;
  }
}
