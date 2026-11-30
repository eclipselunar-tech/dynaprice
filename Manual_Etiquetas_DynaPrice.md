# Manual de instalação e utilização das etiquetas eletrônicas — DynaPrice

Guia para integrantes da equipe configurarem e utilizarem a versão final da integração em Windows, com um ESP32 virtual e LCD 16x2. Não é necessário repetir as etapas experimentais do desenvolvimento.

## 1. Funcionamento do sistema

| Tecnologia | Função |
|---|---|
| Python | Comunicação e processamento |
| Flask | Backend |
| SQLite | Armazenamento de produtos e preços |
| PySerial | Comunicação serial |
| PlatformIO | Compilação do firmware |
| Wokwi | Simulação eletrônica |
| ESP32 | Recebimento das informações |
| LCD 16x2 I2C | Exibição de nome e preço |

```mermaid
flowchart TD
    A[Painel DynaPrice] --> B[Backend Flask]
    B <--> C[Banco SQLite]
    B --> D[PySerial - porta 4000]
    D --> E[ESP32 virtual - Wokwi]
    E --> F[LCD 16x2]
    E -->|OK| B
```

## 2. Pré-requisitos

- Windows e conexão à internet para a instalação inicial.
- Cópia atualizada do projeto DynaPrice.
- [Python](https://www.python.org/downloads/), preferencialmente na mesma versão utilizada no desenvolvimento.
- [Visual Studio Code](https://code.visualstudio.com/).

No VS Code, pressione `Ctrl + Shift + X` e instale as extensões Python (Microsoft), PlatformIO IDE e Wokwi Simulator. Aguarde a instalação completa do PlatformIO.

## 3. Estrutura do projeto

Abra a pasta principal com **File → Open Folder**.

```text
DynaPrice/
├── .venv/
├── dynaprice_ia/
├── static/
├── templates/
├── tests/
├── etiqueta_esp32/
│   ├── src/
│   │   └── firmware_lcd.ino
│   ├── diagram.json
│   ├── enviar_preco_esp32.py
│   ├── platformio.ini
│   └── wokwi.toml
├── app.py
├── aprovacao_ia.py
├── config_etiquetas.json
├── database.py
├── dynaprice_BD.db
└── requirements.txt
```

Se a pasta `etiqueta_esp32` já existir, apenas confira seus arquivos.

## 4. Configuração do ambiente Python

Abra **Terminal → New Terminal** e selecione Command Prompt (CMD). Na raiz do projeto, execute:

```cmd
python -m venv .venv
.venv\Scripts\python.exe -m pip install --upgrade pip
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m pip install pyserial
```

Se o projeto veio de outro computador, recrie o ambiente virtual localmente em vez de reutilizar a pasta `.venv` copiada.

Pressione `Ctrl + Shift + P`, procure `Python: Select Interpreter` e selecione `.venv\Scripts\python.exe`. Se necessário, utilize **Enter interpreter path**.

Verifique o PySerial:

```cmd
.venv\Scripts\python.exe -c "import serial; print(serial.__version__)"
```

## 5. Arquivos do ESP32

Crie a pasta `etiqueta_esp32` e sua subpasta `src`, caso ainda não existam.

- Coloque o firmware final em `etiqueta_esp32/src/firmware_lcd.ino`. Ele inicializa o LCD, recebe nome e preço e retorna `OK`.
- Coloque o script final em `etiqueta_esp32/enviar_preco_esp32.py`.

No script de comunicação, a versão final utiliza:

```python
ser = serial.serial_for_url(self.porta, do_not_open=True)
```

Em vez de `ser = serial.Serial()`. Isso permite utilizar a conexão virtual do Wokwi e portas seriais convencionais. Use os arquivos completos da versão final do projeto, não apenas esse trecho.

## 6. Configuração do PlatformIO

Crie ou confira `etiqueta_esp32/platformio.ini`:

```ini
[env:esp32dev]
platform = espressif32
board = esp32dev
framework = arduino
monitor_speed = 115200
lib_deps =
    marcoschwartz/LiquidCrystal_I2C@1.1.4
```

A plataforma é Espressif32, a placa é ESP32 DevKit, o framework é Arduino e a comunicação serial utiliza 115200 baud. A biblioteca LiquidCrystal_I2C controla o LCD.

## 7. Configuração do Wokwi

### 7.1. Licença

Pressione `Ctrl + Shift + P`, procure `Wokwi: Request a New License` e siga as instruções da extensão. Durante o desenvolvimento foi utilizada a licença Community; a disponibilidade e o procedimento podem variar.

### 7.2. Arquivo wokwi.toml

Crie `etiqueta_esp32/wokwi.toml`:

```toml
[wokwi]
version = 1
firmware = ".pio/build/esp32dev/firmware.bin"
elf = ".pio/build/esp32dev/firmware.elf"
rfc2217ServerPort = 4000
```

Atenção ao nome: `wokwi.toml`, com L no final.

### 7.3. Circuito virtual

Crie `etiqueta_esp32/diagram.json`:

```json
{
    "version": 1,
    "author": "DynaPrice",
    "editor": "wokwi",
    "parts": [
        {"type": "wokwi-esp32-devkit-v1", "id": "esp", "top": 0, "left": 0, "attrs": {}},
        {"type": "wokwi-lcd1602", "id": "lcd", "top": 0, "left": 230, "attrs": {"pins": "i2c"}}
    ],
    "connections": [
        ["esp:VIN", "lcd:VCC", "red", []],
        ["esp:GND.1", "lcd:GND", "black", []],
        ["esp:D21", "lcd:SDA", "green", []],
        ["esp:D22", "lcd:SCL", "blue", []]
    ],
    "dependencies": {}
}
```

Se o editor gráfico abrir automaticamente, clique com o botão direito no arquivo e selecione **Open With... → Text Editor**.

| ESP32 | LCD | Fio |
|---|---|---|
| VIN | VCC | Vermelho |
| GND | GND | Preto |
| GPIO 21 | SDA | Verde |
| GPIO 22 | SCL | Azul |

As conexões acima destinam-se à simulação. A montagem física ainda não foi validada.

## 8. Abrir duas janelas do VS Code

1. Janela 1: mantenha a pasta principal do DynaPrice aberta.
2. Pressione `Ctrl + Shift + N` para abrir outra janela.
3. Na janela 2, use **File → Open Folder** e selecione especificamente `etiqueta_esp32`.
4. Aguarde o PlatformIO reconhecer o projeto.

Não é necessário duplicar a pasta nem abrir uma janela para cada produto.

## 9. Compilar o firmware

Na janela 2, pressione `Ctrl + Shift + P` e procure `PlatformIO: Open PlatformIO Core CLI`. Execute:

```cmd
pio run
```

A primeira compilação pode demorar bastante (aproximadamente 25 minutos durante o desenvolvimento). Aguarde `[SUCCESS]` e confira os arquivos:

```text
.pio/build/esp32dev/firmware.bin
.pio/build/esp32dev/firmware.elf
```

Só será necessário recompilar se o firmware mudar ou os arquivos compilados forem removidos.

## 10. Iniciar o simulador

Na janela 2, pressione `Ctrl + Shift + P`, procure `Wokwi: Start Simulator` e pressione Enter. O LCD deverá mostrar:

```text
DynaPrice
Aguardando...
```

A porta virtual será `rfc2217://127.0.0.1:4000`.

## 11. Testar a comunicação serial

Antes de iniciar o Flask, mantenha o Wokwi aberto e execute na janela 1, na raiz do projeto:

```cmd
.venv\Scripts\python.exe etiqueta_esp32\enviar_preco_esp32.py --porta rfc2217://127.0.0.1:4000 --nome "Arroz 5kg" --preco 12.9
```

Resultado esperado: confirmação `OK` no terminal e LCD mostrando:

```text
Arroz 5kg
R$ 12,90
```

O teste não altera o banco. Não mantenha scripts seriais independentes em execução contínua junto com o backend, pois podem disputar a porta.

## 12. Configuração permanente

Na raiz do projeto, crie ou confira `config_etiquetas.json`:

```json
{
    "etiquetas": {
        "ETQ-001": {
            "porta": "rfc2217://127.0.0.1:4000"
        }
    }
}
```

Não é necessário definir variáveis de ambiente a cada execução. O LCD compartilhado utiliza essa configuração independentemente do produto selecionado.

## 13. Conferir a versão do DynaPrice

Caso tenha recebido uma versão antiga, obtenha os arquivos finais da equipe. Os nomes usados durante o desenvolvimento foram:

| Arquivo de origem | Destino |
|---|---|
| app_fila.txt | app.py |
| index_erros_etiquetas.txt | templates/index.html |
| script_erros_etiquetas.txt | static/js/script.js |
| style_etiquetas.txt | static/css/style.css |
| aprovacao_ia_backend_etiquetas.txt | aprovacao_ia.py |

Copie o conteúdo para os destinos correspondentes somente se precisar atualizar uma versão antiga. Se recebeu o projeto final completo, ignore essa substituição. É necessário também possuir o banco atualizado e os demais módulos. Faça backup antes de substituir qualquer banco existente.

## 14. Iniciar o Flask

Na janela 1, execute:

```cmd
.venv\Scripts\python.exe app.py
```

Acesse [http://127.0.0.1:5000](http://127.0.0.1:5000). Execute diretamente `app.py` para inicializar o monitoramento automático. Mantenha Flask e Wokwi rodando.

## 15. Utilizar o LCD compartilhado

1. Abra **Etiquetas eletrônicas** no menu lateral.
2. Localize **LCD compartilhado**.
3. Escolha um produto cadastrado.
4. Clique em **Exibir no LCD**.
5. Aguarde a confirmação e confira o Wokwi.
6. Para alternar o produto, repita o procedimento.

Não é necessário cadastrar uma etiqueta para cada produto.

## 16. Atualização automática de preços

1. Selecione e envie um produto ao LCD.
2. Abra a seção Produtos e edite o preço desse mesmo produto.
3. Salve e aguarde alguns segundos.
4. Confira o novo preço no Wokwi, sem clicar novamente em Exibir no LCD.

O backend consulta o preço a cada três segundos, além do tempo de comunicação serial. O monitoramento funciona mesmo com o navegador fechado, desde que Flask e Wokwi continuem rodando. Ao alternar o produto, o monitoramento passa a acompanhar o novo produto.

## 17. Cadastro de etiquetas

Na seção Etiquetas eletrônicas, localize **Cadastrar etiqueta**. Exemplo de preenchimento:

| Campo | Exemplo |
|---|---|
| Produto | Café 3 Corações |
| Identificador | ETQ-001 |
| Dispositivo | ESP32 |
| Display | LCD 16x2 |
| Comunicação do display | I2C |

Não cadastre novamente ETQ-001 se ela já existir. O cadastro serve ao gerenciamento individual e à fila; não é obrigatório para o LCD compartilhado.

## 18. Gerenciamento da fila

Alterações de preços de produtos vinculados a etiquetas podem gerar pendências.

| Controle | Função |
|---|---|
| Enviar ao ESP32 | Enviar atualização pendente |
| Remover da fila | Cancelar uma pendência específica |
| Limpar fila | Cancelar todas as pendências |
| Aguardando anterior | Indicar atualização mais antiga da mesma etiqueta |

Cancelar pendências não exclui produtos nem altera seus preços. A limpeza não interrompe o monitoramento automático. O envio manual pela fila, porém, interrompe o monitoramento anterior; para reativá-lo, selecione novamente um produto no LCD compartilhado.

## 19. Solução de problemas

### No module named 'serial'

```cmd
.venv\Scripts\python.exe -m pip install pyserial
```

### pio não é reconhecido

Abra `PlatformIO: Open PlatformIO Core CLI` e execute `pio run`.

### Wokwi não encontra a configuração

Confira o nome `wokwi.toml` e se `etiqueta_esp32` é a pasta principal da segunda janela.

### Firmware não encontrado

Execute `pio run` e confira os caminhos dos arquivos `.bin` e `.elf`.

### ESP32 sem confirmação

Confira se Wokwi está rodando, se a porta é 4000, se o JSON está correto, se o firmware iniciou e se nenhum outro script está utilizando a comunicação serial.

### Erro 404 ao limpar a fila

Encerre Flask com `Ctrl + C`, reinicie com `.venv\Scripts\python.exe app.py` e atualize o navegador com `Ctrl + F5`. Se persistir, confira as rotas:

```cmd
.venv\Scripts\python.exe -m flask --app app routes
```

Rotas esperadas:

```text
/api/etiquetas/lcd
/api/etiquetas/pendentes
/api/etiquetas/pendentes/cancelar
/api/etiquetas/atualizacoes/<int:id_atualizacao>/cancelar
/api/etiquetas/atualizacoes/<int:id_atualizacao>/processar
```

### LCD não atualiza automaticamente

Confirme que Flask foi iniciado diretamente por `app.py` e que o produto foi enviado pelo LCD compartilhado. Após reiniciar Flask, selecione novamente o produto.

## 20. Teste de recuperação

1. Selecione um produto e confirme sua exibição.
2. Encerre Wokwi.
3. Altere o preço do produto monitorado.
4. Aguarde a mensagem de erro.
5. Reinicie Wokwi.
6. Aguarde uma nova tentativa automática e confira o preço.

Uma desconexão pode não ser detectada imediatamente quando o preço permanece igual, pois não há verificação contínua de conectividade nesse caso.

## 21. Utilização diária

Depois da configuração inicial:

1. Abra a pasta principal do DynaPrice no VS Code.
2. Abra `etiqueta_esp32` em outra janela.
3. Execute `Wokwi: Start Simulator`.
4. Na raiz do projeto, execute `.venv\Scripts\python.exe app.py`.
5. Acesse http://127.0.0.1:5000.
6. Selecione um produto no LCD compartilhado.

## 22. Roteiro de apresentação

| Etapa | Ação | Objetivo |
|---|---|---|
| 1 | Apresentar ESP32 virtual | Mostrar os componentes |
| 2 | Selecionar produto | Integração com o banco |
| 3 | Exibir no LCD | Comunicação serial |
| 4 | Alterar preço | Atualização automática |
| 5 | Conferir LCD | Comprovar integração |
| 6 | Alternar produto | LCD compartilhado |
| 7 | Gerenciar fila | Controle de pendências |
| 8 | Desconectar Wokwi | Tratamento de falhas |
| 9 | Reconectar Wokwi | Recuperação automática |

## 23. Checklist de instalação e validação

- [ ] Python instalado
- [ ] VS Code instalado
- [ ] Extensão Python instalada
- [ ] PlatformIO instalado
- [ ] Wokwi instalado e licença ativada
- [ ] Projeto atualizado
- [ ] Ambiente virtual configurado
- [ ] Dependências instaladas
- [ ] PySerial instalado
- [ ] Firmware na pasta src
- [ ] Script de comunicação configurado
- [ ] platformio.ini configurado
- [ ] wokwi.toml configurado
- [ ] diagram.json configurado
- [ ] Firmware compilado com sucesso
- [ ] Simulador iniciado
- [ ] Comunicação serial testada
- [ ] config_etiquetas.json configurado
- [ ] Flask iniciado
- [ ] LCD compartilhado funcionando
- [ ] Alternância de produtos funcionando
- [ ] Atualização automática funcionando
- [ ] Remoção e limpeza da fila funcionando
- [ ] Tratamento de erros e recuperação testados

## 24. Considerações finais

A integração permite comunicação efetiva com o firmware virtual, exibição de nome e preço, alternância de produtos, atualização automática, confirmação de recebimento, gerenciamento de pendências e recuperação de falhas.

### Limitações

- Apenas um produto pode ser exibido e monitorado por vez no LCD compartilhado.
- A montagem física e o fluxo completo de aprovação da IA até o dispositivo ainda precisam de validação específica.
- O monitoramento precisa ser reativado após reiniciar Flask.

### Nota sobre este manual

Adaptado do manual de desenvolvimento para Markdown, considerando uma instalação nova em Windows. As prévias interativas foram convertidas em exemplos textuais e diagramas. Os arquivos de código são referenciados pelos nomes e caminhos do projeto, não incorporados ao manual. Alguns anexos antigos expiraram; solicite à equipe os arquivos finais caso não estejam na cópia do projeto. Não foi realizada uma nova instalação em outro computador nesta conversão.
