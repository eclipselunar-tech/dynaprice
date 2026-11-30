#!/usr/bin/env python3
"""
DynaPrice - envia o preço de um produto para o display do ESP32 por cabo USB.

Este arquivo é independente do projeto: não importa nem altera app.py,
database.py ou o banco. Dependência única:  pip install pyserial

Exemplos:
    python enviar_preco_esp32.py --listar-portas

    # Envia uma vez o preço atual do produto (lendo a API do DynaPrice)
    python enviar_preco_esp32.py --porta COM3 --codigo 7890000000001

    # Fica acompanhando: reenvia sempre que o preço mudar (confere a cada 3 s)
    python enviar_preco_esp32.py --porta COM3 --codigo 7890000000001 --intervalo 3

    # Lê direto do arquivo .db (somente leitura), sem precisar do Flask rodando
    python enviar_preco_esp32.py --porta COM3 --codigo 7890000000001 --banco dynaprice_BD_atualizado.db

    # Teste do display sem API nem banco
    python enviar_preco_esp32.py --porta COM3 --nome "Arroz 5kg" --preco 12.9

Para integrar em outro código (ex.: o colega que fará a API):
    from enviar_preco_esp32 import DisplayESP32
    with DisplayESP32("COM3") as display:
        display.enviar("Arroz 5kg", 12.90)
"""

import argparse
import sqlite3
import sys
import time
import unicodedata
import json
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal, ROUND_HALF_UP

import serial
from serial.tools import list_ports

COLUNAS_LCD = 16
BAUD = 115200


# --------------------------------------------------------------------------
# Formatação (o LCD 16x2 não tem acentos nem aceita linhas longas)
# --------------------------------------------------------------------------

def sem_acentos(texto):
    normal = unicodedata.normalize("NFKD", str(texto))
    ascii_ = normal.encode("ascii", "ignore").decode("ascii")
    return " ".join(ascii_.split())


def formatar_preco(valor):
    """12.9 -> 'R$ 12,90' | 1234.5 -> 'R$ 1.234,50'"""
    d = Decimal(str(valor)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    inteiro, decimais = f"{d:.2f}".split(".")
    inteiro = f"{int(inteiro):,}".replace(",", ".")
    return f"R$ {inteiro},{decimais}"


def formatar_nome(nome):
    return sem_acentos(nome).replace("|", " ")[:COLUNAS_LCD]


# --------------------------------------------------------------------------
# Comunicação com o ESP32
# --------------------------------------------------------------------------

class ErroDisplay(Exception):
    pass


class DisplayESP32:
    def __init__(self, porta, baud=BAUD, timeout_resposta=2.0):
        self.porta = porta
        self.baud = baud
        self.timeout_resposta = timeout_resposta
        self.serial = None

    def abrir(self):
        ser = serial.serial_for_url(self.porta, do_not_open=True)
        ser.port = self.porta
        ser.baudrate = self.baud
        ser.timeout = self.timeout_resposta
        # Evita (na maioria das placas) o reset do ESP32 ao abrir a porta.
        ser.dtr = False
        ser.rts = False
        ser.open()
        self.serial = ser
        time.sleep(2.0)  # margem caso a placa tenha reiniciado mesmo assim
        ser.reset_input_buffer()

    def fechar(self):
        if self.serial and self.serial.is_open:
            self.serial.close()
        self.serial = None

    def __enter__(self):
        self.abrir()
        return self

    def __exit__(self, *_):
        self.fechar()

    def enviar(self, nome, preco):
        """Envia nome e preço (número) ao display. Retorna o texto de preço
        enviado. Lança ErroDisplay se o ESP32 não confirmar."""
        if self.serial is None or not self.serial.is_open:
            raise ErroDisplay("Porta serial fechada.")

        preco_texto = formatar_preco(preco)
        linha = f"P|{formatar_nome(nome)}|{preco_texto}\n"

        try:
            self.serial.reset_input_buffer()
            self.serial.write(linha.encode("ascii"))
            self.serial.flush()
            resposta = self.serial.readline().decode("ascii", "ignore").strip()
        except serial.SerialException as erro:
            raise ErroDisplay(f"Falha na porta serial: {erro}") from erro

        if resposta != "OK":
            raise ErroDisplay(
                f"ESP32 nao confirmou (resposta: {resposta!r}). "
                "Verifique cabo, porta, baud e se o firmware esta gravado."
            )
        return preco_texto


# --------------------------------------------------------------------------
# Fontes do produto (API ou banco). Troque/estenda aqui se a API mudar.
# --------------------------------------------------------------------------

class ProdutoNaoEncontrado(Exception):
    pass


def produto_pela_api(base_url, codigo_barras):
    """Usa a rota que já existe no app.py: GET /api/produtos/<codigo_barras>"""
    url = f"{base_url.rstrip('/')}/api/produtos/{urllib.parse.quote(codigo_barras)}"
    try:
        with urllib.request.urlopen(url, timeout=5) as resposta:
            dados = json.load(resposta)
    except urllib.error.HTTPError as erro:
        if erro.code == 404:
            raise ProdutoNaoEncontrado(codigo_barras) from erro
        raise
    return dados["nome"], dados["preco_atual"]


def produto_pelo_banco(caminho_db, codigo_barras):
    """Leitura direta do SQLite, em modo somente leitura."""
    conexao = sqlite3.connect(f"file:{caminho_db}?mode=ro", uri=True, timeout=5)
    try:
        linha = conexao.execute(
            "SELECT nome, preco_atual FROM produtos "
            "WHERE codigo_barras = ? AND ativo = 1",
            (codigo_barras,),
        ).fetchone()
    finally:
        conexao.close()
    if linha is None:
        raise ProdutoNaoEncontrado(codigo_barras)
    return linha[0], linha[1]


# --------------------------------------------------------------------------
# Linha de comando
# --------------------------------------------------------------------------

def listar_portas():
    portas = list(list_ports.comports())
    if not portas:
        print("Nenhuma porta serial encontrada. Confira o cabo (precisa ser de dados).")
    for p in portas:
        print(f"{p.device}\t{p.description}")


def main():
    ap = argparse.ArgumentParser(description="Envia o preco de um produto ao display ESP32 por USB.")
    ap.add_argument("--listar-portas", action="store_true", help="lista as portas seriais e sai")
    ap.add_argument("--porta", help="porta do ESP32 (ex.: COM3 ou /dev/ttyUSB0)")
    ap.add_argument("--codigo", help="codigo de barras do produto")
    ap.add_argument("--api", default="http://127.0.0.1:5000", help="URL da API (padrao: %(default)s)")
    ap.add_argument("--banco", help="le direto do arquivo .db em vez da API")
    ap.add_argument("--intervalo", type=float, help="segundos entre conferencias; sem isso, envia uma vez")
    ap.add_argument("--nome", help="(teste) nome manual")
    ap.add_argument("--preco", type=float, help="(teste) preco manual")
    args = ap.parse_args()

    if args.listar_portas:
        listar_portas()
        return 0

    if not args.porta:
        ap.error("informe --porta (use --listar-portas para descobrir)")

    manual = args.nome is not None and args.preco is not None
    if not manual and not args.codigo:
        ap.error("informe --codigo, ou --nome e --preco para teste manual")

    def obter():
        if manual:
            return args.nome, args.preco
        if args.banco:
            return produto_pelo_banco(args.banco, args.codigo)
        return produto_pela_api(args.api, args.codigo)

    display = DisplayESP32(args.porta)
    try:
        display.abrir()
    except serial.SerialException as erro:
        print(f"Nao foi possivel abrir {args.porta}: {erro}", file=sys.stderr)
        return 1

    ultimo = None
    try:
        while True:
            try:
                nome, preco = obter()
                atual = (formatar_nome(nome), formatar_preco(preco))

                if atual != ultimo:
                    display.enviar(nome, preco)
                    ultimo = atual
                    print(f"[{time.strftime('%H:%M:%S')}] Enviado: {atual[0]} | {atual[1]}")

            except ProdutoNaoEncontrado:
                print(f"Produto {args.codigo} nao encontrado (ou inativo).", file=sys.stderr)
                if args.intervalo is None:
                    return 2
            except ErroDisplay as erro:
                print(f"Display: {erro}", file=sys.stderr)
                ultimo = None  # tenta reenviar no proximo ciclo
                if args.intervalo is None:
                    return 3
            except (urllib.error.URLError, sqlite3.Error, OSError) as erro:
                print(f"Fonte de dados indisponivel: {erro}", file=sys.stderr)
                if args.intervalo is None:
                    return 4

            if args.intervalo is None:
                return 0
            time.sleep(args.intervalo)
    except KeyboardInterrupt:
        print("\nEncerrado.")
        return 0
    finally:
        display.fechar()


if __name__ == "__main__":
    sys.exit(main())
