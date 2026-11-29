"""
Testes do MODO ADMINISTRADOR (parâmetro modo_administrador=True). Separados dos testes antigos.

Regras conferidas:
    - Sem o parâmetro (ou com False): resultado igual ao de sempre, sem chaves novas.
    - Com True e base pequena: estimativa a partir de 1 dia, confiança 0.1, "aviso"
      preenchido e a análise NÃO é gravada (id_analise = None).
    - Com True e histórico completo: mesmos valores do modo normal, aviso = None.

Como rodar (na pasta do projeto):
    python -m pytest -v
"""

import json
import sqlite3

import pytest

from dynaprice_ia import ProdutoInativo, avaliar_promocao, recalcular_preco
from dynaprice_ia.config import CONFIANCA_POUCO_HISTORICO, LIMITE_VARIACAO_PRECO

CAFE, IOGURTE = 3, 8
BISCOITO_LANCAMENTO, SUCO_INATIVO, AZEITE_SEM_VENDAS = 13, 14, 15
CHAVES_NORMAIS = {"produto_id", "preco_atual", "preco_sugerido", "demanda_prevista", "confianca",
                  "id_analise", "situacao", "motivo", "variacao_percentual", "cobertura_dias"}


def contar_analises(banco) -> int:
    c = sqlite3.connect(banco)
    total = c.execute("SELECT COUNT(*) FROM analises_ia").fetchone()[0]
    c.close()
    return total


@pytest.fixture
def banco_tres_dias_estoque_baixo(tmp_path, banco_teste):
    """
    Banco "recém-começado": 1 produto, 3 dias de vendas (2 por dia) e só 3 unidades em
    estoque. Não dá para treinar o modelo (o modo admin usa a média simples) e o estoque
    acaba em ~1,5 dia, então a estimativa deve sugerir SUBIR o preço.
    """
    origem = sqlite3.connect(banco_teste)
    comandos = [sql for (sql,) in origem.execute(
        "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")]
    origem.close()
    caminho = tmp_path / "tres_dias.db"
    c = sqlite3.connect(caminho)
    for sql in comandos:
        c.execute(sql)
    c.execute("INSERT INTO produtos (codigo_barras, nome, preco_atual, estoque_atual) "
              "VALUES ('T-1', 'Produto teste', 10.0, 3)")
    for dia in ("2026-11-08", "2026-11-09", "2026-11-10"):
        cur = c.execute("INSERT INTO vendas (data_hora, valor_total) VALUES (?, 20)", (f"{dia} 10:00:00",))
        c.execute("INSERT INTO itens_venda (id_venda, id_produto, quantidade, preco_unitario, subtotal) "
                  "VALUES (?, 1, 2, 10.0, 20.0)", (cur.lastrowid,))
    c.commit()
    c.close()
    return caminho


# ---------------------------------------------------------------------------
# Modo normal continua igual
# ---------------------------------------------------------------------------
def test_sem_parametro_nao_tem_chaves_novas(banco_teste):
    r = recalcular_preco(BISCOITO_LANCAMENTO, banco_teste)
    assert set(r) == CHAVES_NORMAIS
    assert r["situacao"] == "POUCO_HISTORICO" and isinstance(r["id_analise"], int)


def test_false_explicito_igual_ao_padrao(banco_teste):
    padrao = recalcular_preco(CAFE, banco_teste)
    explicito = recalcular_preco(CAFE, banco_teste, modo_administrador=False)
    padrao.pop("id_analise"), explicito.pop("id_analise")  # cada chamada grava uma linha nova
    assert padrao == explicito


def test_promocao_sem_parametro_nao_tem_chaves_novas(banco_teste):
    r = avaliar_promocao(BISCOITO_LANCAMENTO, 10, 7, banco_teste)
    assert "aviso" not in r and "modo_administrador" not in r


# ---------------------------------------------------------------------------
# Modo administrador com base pequena
# ---------------------------------------------------------------------------
def test_admin_biscoito_mostra_estimativa_com_aviso(banco_teste):
    r = recalcular_preco(BISCOITO_LANCAMENTO, banco_teste, modo_administrador=True)
    assert r["modo_administrador"] is True
    assert "Base pequena" in r["aviso"] and "não confiável" in r["aviso"]
    assert r["confianca"] == pytest.approx(CONFIANCA_POUCO_HISTORICO)
    assert r["situacao"] in ("SUBIR", "DESCER", "MANTER")  # não é mais POUCO_HISTORICO
    assert r["demanda_prevista"] > 0
    assert abs(r["preco_sugerido"] / r["preco_atual"] - 1) <= LIMITE_VARIACAO_PRECO + 1e-9
    json.dumps(r)


def test_admin_base_pequena_nao_grava_analise(banco_teste):
    antes = contar_analises(banco_teste)
    r = recalcular_preco(BISCOITO_LANCAMENTO, banco_teste, modo_administrador=True)
    assert r["id_analise"] is None
    assert contar_analises(banco_teste) == antes


def test_admin_azeite_sem_vendas_mantem_preco(banco_teste):
    antes = contar_analises(banco_teste)
    r = recalcular_preco(AZEITE_SEM_VENDAS, banco_teste, modo_administrador=True)
    assert r["situacao"] == "POUCO_HISTORICO" and r["preco_sugerido"] == r["preco_atual"]
    assert "Não há dados" in r["aviso"] and r["id_analise"] is None
    assert contar_analises(banco_teste) == antes


def test_admin_suco_inativo_continua_dando_erro(banco_teste):
    with pytest.raises(ProdutoInativo):
        recalcular_preco(SUCO_INATIVO, banco_teste, modo_administrador=True)
    with pytest.raises(ProdutoInativo):
        avaliar_promocao(SUCO_INATIVO, 10, 7, banco_teste, modo_administrador=True)


def test_admin_banco_sem_modelo_usa_media_simples(banco_tres_dias_estoque_baixo):
    """3 dias de vendas: normal = preço mantido; admin = média simples (2/dia x 7 = 14) e sobe."""
    normal = recalcular_preco(1, banco_tres_dias_estoque_baixo)
    assert normal["situacao"] == "POUCO_HISTORICO" and normal["preco_sugerido"] == 10.0

    admin = recalcular_preco(1, banco_tres_dias_estoque_baixo, modo_administrador=True)
    assert "média simples" in admin["aviso"]
    assert admin["demanda_prevista"] == 14
    assert admin["situacao"] == "SUBIR" and 10.0 < admin["preco_sugerido"] <= 11.0
    assert admin["id_analise"] is None


# ---------------------------------------------------------------------------
# Modo administrador com histórico completo = modo normal
# ---------------------------------------------------------------------------
def test_admin_com_historico_completo_igual_ao_normal(banco_teste):
    normal = recalcular_preco(CAFE, banco_teste)
    admin = recalcular_preco(CAFE, banco_teste, modo_administrador=True)
    assert admin["aviso"] is None and isinstance(admin["id_analise"], int)  # grava normalmente
    for chave in CHAVES_NORMAIS - {"id_analise"}:
        assert admin[chave] == normal[chave]


# ---------------------------------------------------------------------------
# Promoções no modo administrador
# ---------------------------------------------------------------------------
def test_admin_promocao_biscoito_mostra_so_cenario_sem_promocao(banco_teste):
    normal = avaliar_promocao(BISCOITO_LANCAMENTO, 10, 7, banco_teste)
    admin = avaliar_promocao(BISCOITO_LANCAMENTO, 10, 7, banco_teste, modo_administrador=True)
    assert admin["veredito"] == "arriscado"
    assert admin["demanda_sem_promocao"] > 0
    assert admin["demanda_com_promocao"] is None and admin["receita_com"] is None  # efeito não inventado
    assert "Base pequena" in admin["aviso"]
    assert normal["veredito"] == "arriscado"
    json.dumps(admin)


def test_admin_promocao_azeite_sem_vendas(banco_teste):
    r = avaliar_promocao(AZEITE_SEM_VENDAS, 10, 7, banco_teste, modo_administrador=True)
    assert r["veredito"] == "arriscado" and "Não há dados" in r["aviso"]


def test_admin_promocao_com_historico_completo_igual_ao_normal(banco_teste):
    normal = avaliar_promocao(IOGURTE, 15, 7, banco_teste)
    admin = avaliar_promocao(IOGURTE, 15, 7, banco_teste, modo_administrador=True)
    assert admin.pop("aviso") is None and admin.pop("modo_administrador") is True
    assert admin == normal


def test_admin_promocao_nao_grava_nada(banco_teste):
    antes = contar_analises(banco_teste)
    avaliar_promocao(BISCOITO_LANCAMENTO, 10, 7, banco_teste, modo_administrador=True)
    assert contar_analises(banco_teste) == antes
