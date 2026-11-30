from kivy.app import App
from kivy.uix.boxlayout import BoxLayout
from kivy.uix.button import Button
from kivy.uix.textinput import TextInput

class CalculatorApp(App):
    def build(self):
        self.expression = ""
        layout = BoxLayout(orientation='vertical', padding=10, spacing=10)
        self.display = TextInput(text='', font_size=32, readonly=True, halign='right', multiline=False)
        layout.add_widget(self.display)
        buttons = [
            ['7', '8', '9', '/'],
            ['4', '5', '6', '*'],
            ['1', '2', '3', '-'],
            ['0', '.', 'C', '+'],
            ['=', '', '', '']
        ]
        for row in buttons:
            h = BoxLayout(spacing=10)
            for label in row:
                if label == '':
                    continue
                btn = Button(text=label, font_size=28)
                btn.bind(on_press=self.on_button_press)
                h.add_widget(btn)
            layout.add_widget(h)
        return layout

    def on_button_press(self, instance):
        t = instance.text
        if t == 'C':
            self.expression = ""
        elif t == '=':
            try:
                self.expression = str(eval(self.expression))
            except:
                self.expression = "Error"
        else:
            self.expression += t
        self.display.text = self.expression

if __name__ == '__main__':
    CalculatorApp().run()
