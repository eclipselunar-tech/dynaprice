/*
  DynaPrice - Display ESP32 por cabo USB (serial)

  Recebe do computador uma linha no formato:

      P|<nome do produto>|<preco com R$>\n        ex.:  P|Arroz Tipo 1 5kg|R$ 12,90

  e mostra no LCD 16x2:
      linha 1: nome (até 16 caracteres)
      linha 2: preço alinhado à direita

  Responde "OK" quando exibiu, ou "ERR" se a linha for inválida.
  O último preço permanece no display até chegar outro.

  Hardware:  ESP32 DevKit + LCD 16x2 com módulo I2C (PCF8574)
      LCD GND -> GND    LCD VCC -> VIN (5V)
      LCD SDA -> GPIO21    LCD SCL -> GPIO22

  Biblioteca (Gerenciador de Bibliotecas da Arduino IDE):
      "LiquidCrystal I2C" de Frank de Brabander

  Se o display ficar apagado ou só com quadrados:
      - troque LCD_ADDR para 0x3F;
      - ajuste o potenciômetro azul de contraste atrás do módulo.
*/

#include <Wire.h>
#include <LiquidCrystal_I2C.h>

#define LCD_ADDR     0x27
#define LCD_COLUNAS  16
#define LCD_LINHAS   2
#define BAUD         115200
#define MAX_LINHA    64

LiquidCrystal_I2C lcd(LCD_ADDR, LCD_COLUNAS, LCD_LINHAS);

String linha = "";
bool linhaEstourou = false;

void mostrar(const String& nome, const String& preco) {
  lcd.clear();

  lcd.setCursor(0, 0);
  lcd.print(nome.substring(0, LCD_COLUNAS));

  String p = preco.substring(0, LCD_COLUNAS);
  int coluna = LCD_COLUNAS - p.length();   // alinha à direita
  lcd.setCursor(coluna, 1);
  lcd.print(p);
}

void processarLinha(const String& l) {
  // Formato esperado: P|nome|preco
  if (linhaEstourou || l.length() < 5 || l.charAt(0) != 'P' || l.charAt(1) != '|') {
    Serial.println("ERR");
    return;
  }

  int sep = l.indexOf('|', 2);
  if (sep < 0) {
    Serial.println("ERR");
    return;
  }

  String nome  = l.substring(2, sep);
  String preco = l.substring(sep + 1);

  if (preco.length() == 0) {
    Serial.println("ERR");
    return;
  }

  mostrar(nome, preco);
  Serial.println("OK");
}

void setup() {
  Serial.begin(BAUD);
  Wire.begin(21, 22);

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("DynaPrice");
  lcd.setCursor(0, 1);
  lcd.print("Aguardando...");
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();

    if (c == '\n') {
      processarLinha(linha);
      linha = "";
      linhaEstourou = false;
    } else if (c != '\r') {
      if (linha.length() < MAX_LINHA) {
        linha += c;
      } else {
        linhaEstourou = true;   // descarta o excesso até o fim da linha
      }
    }
  }
}
