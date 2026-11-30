document.addEventListener("DOMContentLoaded", () => {
    configurarNavegacao();
    configurarEtiquetas();
    configurarCaixaRapido();
    configurarFiltrosGraficos();
    document.getElementById("ia-modo")?.addEventListener("change", (evento) => {
        document.getElementById("ia-modo-aviso").hidden = evento.target.value !== "admin";
        document.getElementById("ia-resultado").hidden = true;
        document.getElementById("ia-decisao").hidden = true;
        analiseAtualIA = null;
        atualizarTexto("ia-mensagem", "Selecione um produto e execute uma nova análise.");
    });
    carregarDashboard();
});

const TITULOS_SECOES = {
    dashboard: "Dashboard",
    produtos: "Produtos",
    estoque: "Estoque",
    vendas: "Vendas",
    etiquetas: "Etiquetas eletrônicas",
    caixa: "Caixa / PDV",
    ia: "Inteligência Artificial"
};

const CONFIGURACOES_SECOES = {
    estoque: {
        url: "/api/estoque",
        destino: "estoque-lista",
        tipo: "estoque"
    },
    vendas: {
        url: "/api/vendas",
        destino: "vendas-lista",
        tipo: "vendas"
    },
    etiquetas: {
        url: "/api/etiquetas/pendentes",
        destino: "etiquetas-lista",
        tipo: "etiquetas",
        campo: "atualizacoes"
    }
};

let pdvProdutos = [];
let pdvCarrinho = [];
let pdvVendaEmAndamento = false;
let dashboardVendasCache = [];
let dashboardGraficoPontos = [];
let dashboardProdutosRequisicao = 0;
let dashboardDetalhesCache = new Map();

function configurarNavegacao() {
    const menus = document.querySelectorAll(".menu-item");
    const botaoSidebar = document.getElementById("toggle-sidebar");

    if (botaoSidebar) {
        botaoSidebar.addEventListener("click", () => {
            const escondida = document.body.classList.toggle("sidebar-hidden");

            botaoSidebar.setAttribute("aria-expanded", String(!escondida));
            botaoSidebar.setAttribute(
                "aria-label",
                escondida ? "Abrir menu lateral" : "Fechar menu lateral"
            );
        });
    }

    menus.forEach((menu) => {
        menu.addEventListener("click", async (evento) => {
            evento.preventDefault();

            const secao = menu.dataset.view;
            if (!secao) return;

            menus.forEach((item) => {
                item.classList.toggle("active", item === menu);
            });

            document.querySelectorAll(".page-view").forEach((view) => {
                view.hidden = view.id !== `${secao}-view`;
            });

            atualizarTexto("page-title", TITULOS_SECOES[secao] || "DynaPrice");

            try {
                if (secao === "ia") {
                    await carregarTelaIA();
                } else if (secao === "caixa") {
                    await pdvInicializar();
                } else if (secao === "dashboard") {
                    await carregarDashboard();
                } else {
                    await carregarSecao(secao);
                }
            } catch (erro) {
                console.error(`Erro ao abrir a seção ${secao}:`, erro);
            }
        });
    });
}

async function buscarDados(url) {
    const resposta = await fetch(url);
    const resultado = await resposta.json().catch(() => null);

    if (!resposta.ok) {
        throw new Error(
            resultado?.erro || `Erro HTTP ${resposta.status}`
        );
    }

    if (resultado === null) {
        throw new Error("O servidor retornou uma resposta inválida.");
    }

    return resultado;
}

async function enviarDados(url, metodo, dados) {
    const resposta = await fetch(url, {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dados)
    });

    const resultado = await resposta.json().catch(() => ({}));

    if (!resposta.ok) {
        throw new Error(
            resultado.erro || `Não foi possível concluir a operação (HTTP ${resposta.status}).`
        );
    }

    return resultado;
}

function atualizarTexto(id, valor) {
    const elemento = document.getElementById(id);
    if (elemento) elemento.textContent = valor;
}

function obterValor(objeto, campos, padrao = "—") {
    for (const campo of campos) {
        if (objeto?.[campo] !== undefined && objeto[campo] !== null) {
            return objeto[campo];
        }
    }

    return padrao;
}

function formatarPreco(valor) {
    const preco = Number(valor);

    if (!Number.isFinite(preco)) {
        return "Preço indisponível";
    }

    return preco.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}

function criarElemento(tag, classe = "", texto) {
    const elemento = document.createElement(tag);

    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;

    return elemento;
}

function obterLista(resposta, campo = null) {
    if (Array.isArray(resposta)) return resposta;
    if (campo && Array.isArray(resposta?.[campo])) return resposta[campo];
    return [];
}

async function carregarDashboard() {
    try {
        const [produtosResposta, vendasResposta, estoque, etiquetas] =
            await Promise.all([
                buscarDados("/api/produtos"),
                buscarDados("/api/vendas"),
                buscarDados("/api/estoque/baixo?limite=5"),
                buscarDados("/api/etiquetas/pendentes")
            ]);

        const produtos = obterLista(produtosResposta, "produtos");
        const vendas = obterLista(vendasResposta, "vendas");

        atualizarTexto("total-produtos", produtos.length);
        atualizarTexto("total-vendas", vendas.length);
        atualizarTexto(
            "estoque-baixo",
            obterValor(
                estoque,
                ["quantidade_produtos"],
                obterLista(estoque, "produtos").length
            )
        );
        atualizarTexto(
            "etiquetas-pendentes",
            obterValor(
                etiquetas,
                ["quantidade_pendentes"],
                obterLista(etiquetas, "atualizacoes").length
            )
        );

        dashboardVendasCache = vendas;
        renderizarGraficoVendas(vendas);
        void carregarGraficoProdutosMaisVendidos(vendas);
        renderizarAlertasDashboard(estoque, etiquetas);
        mostrarProdutos(produtos);

        atualizarTexto("api-status", "Conectado");
        atualizarTexto("status-titulo", "Sistema conectado");
        atualizarTexto(
            "status-descricao",
            "O servidor Flask respondeu corretamente."
        );
    } catch (erro) {
        console.error("Erro ao carregar dashboard:", erro);

        atualizarTexto("api-status", "Sem conexão");
        atualizarTexto("status-titulo", "Falha na conexão");
        atualizarTexto(
            "status-descricao",
            "Não foi possível consultar todos os dados da API."
        );

        const lista = document.getElementById("lista-produtos");
        if (lista) lista.textContent = "Não foi possível carregar os produtos.";
    }
}

function mostrarProdutos(produtos) {
    const lista = document.getElementById("lista-produtos");
    if (!lista) return;

    lista.replaceChildren();

    if (!produtos.length) {
        lista.textContent = "Nenhum produto cadastrado.";
        return;
    }

    produtos.slice(0, 5).forEach((produto) => {
        const linha = criarElemento("div", "product-row");
        const informacoes = criarElemento("div");

        informacoes.append(
            criarElemento(
                "div",
                "product-name",
                produto.nome || "Produto sem nome"
            ),
            criarElemento(
                "div",
                "product-code",
                `Código: ${produto.codigo_barras || "Não informado"}`
            )
        );

        linha.append(
            informacoes,
            criarElemento(
                "div",
                "product-price",
                formatarPreco(produto.preco_atual)
            )
        );

        lista.appendChild(linha);
    });
}

async function carregarSecao(secao) {
    if (secao === "etiquetas") return carregarEtiquetas();
    if (secao === "produtos") {
        await carregarProdutosCompletos();
        return;
    }

    const config = CONFIGURACOES_SECOES[secao];
    if (!config) return;

    const destino = document.getElementById(config.destino);
    if (!destino) return;

    destino.textContent = "Carregando dados...";

    try {
        const resposta = await buscarDados(config.url);
        const registros = obterLista(resposta, config.campo);

        mostrarRegistros(destino, registros, config.tipo);
    } catch (erro) {
        console.error(`Erro ao carregar ${secao}:`, erro);
        destino.textContent =
            "Não foi possível carregar os dados. Verifique a API.";
    }
}

async function carregarProdutosCompletos() {
    const destino = document.getElementById("produtos-lista-completa");
    if (!destino) return;

    destino.textContent = "Carregando produtos...";

    try {
        const produtos = await buscarDados("/api/produtos");

        if (!Array.isArray(produtos)) {
            throw new Error("Formato inesperado na resposta de produtos.");
        }

        renderizarTelaProdutos(destino, produtos);
    } catch (erro) {
        console.error("Erro ao carregar produtos:", erro);
        destino.replaceChildren();

        const mensagem = criarElemento(
            "p",
            "error-message",
            "Não foi possível carregar os produtos."
        );
        const tentarNovamente = criarElemento(
            "button",
            "btn-secondary",
            "Tentar novamente"
        );

        tentarNovamente.type = "button";
        tentarNovamente.addEventListener(
            "click",
            carregarProdutosCompletos
        );

        destino.append(mensagem, tentarNovamente);
    }
}

function renderizarTelaProdutos(destino, produtos) {
    destino.replaceChildren();

    const busca = document.getElementById("pesquisa-produtos");
    const filtroCategoria = document.getElementById("filtro-categoria");
    const filtroEstoque = document.getElementById("filtro-estoque");
    const limparFiltros = document.getElementById("limpar-filtros");
    const resultado = document.getElementById("produtos-resultado");
    const formularioArea = criarElemento("div", "product-form-area");
    const tabelaArea = criarElemento("div", "products-table-area");

    destino.append(formularioArea, tabelaArea);

    atualizarTexto("produtos-total", produtos.length);
    atualizarTexto(
        "produtos-baixo",
        produtos.filter((produto) => {
            const estoque = Number(produto.estoque_atual);
            return Number.isFinite(estoque) && estoque > 0 && estoque <= 5;
        }).length
    );
    atualizarTexto(
        "produtos-zerados",
        produtos.filter((produto) => Number(produto.estoque_atual) === 0).length
    );

    if (filtroCategoria) {
        const categoriaAnterior = filtroCategoria.value;
        const categorias = [...new Set(
            produtos
                .map((produto) => String(produto.categoria || "").trim())
                .filter(Boolean)
        )].sort((a, b) => a.localeCompare(b, "pt-BR"));

        filtroCategoria.replaceChildren(
            criarElemento("option", "", "Todas as categorias")
        );
        filtroCategoria.options[0].value = "";

        categorias.forEach((categoria) => {
            const opcao = criarElemento("option", "", categoria);
            opcao.value = categoria;
            filtroCategoria.appendChild(opcao);
        });

        filtroCategoria.value = categorias.includes(categoriaAnterior)
            ? categoriaAnterior
            : "";
    }

    function atualizarTabela() {
        const termo = (busca?.value || "")
            .trim()
            .toLocaleLowerCase("pt-BR");
        const categoriaSelecionada = filtroCategoria?.value || "";
        const situacaoSelecionada = filtroEstoque?.value || "";

        const filtrados = produtos.filter((produto) => {
            const nome = String(produto.nome || "")
                .toLocaleLowerCase("pt-BR");
            const codigo = String(produto.codigo_barras || "")
                .toLocaleLowerCase("pt-BR");
            const categoria = String(produto.categoria || "").trim();
            const estoque = Number(produto.estoque_atual);

            const correspondePesquisa =
                nome.includes(termo) || codigo.includes(termo);
            const correspondeCategoria =
                !categoriaSelecionada || categoria === categoriaSelecionada;

            let correspondeEstoque = true;

            if (situacaoSelecionada === "zerado") {
                correspondeEstoque = estoque === 0;
            } else if (situacaoSelecionada === "baixo") {
                correspondeEstoque =
                    Number.isFinite(estoque) && estoque > 0 && estoque <= 5;
            } else if (situacaoSelecionada === "normal") {
                correspondeEstoque =
                    Number.isFinite(estoque) && estoque > 5;
            }

            return (
                correspondePesquisa &&
                correspondeCategoria &&
                correspondeEstoque
            );
        });

        if (resultado) {
            resultado.textContent =
                `${filtrados.length} de ${produtos.length} produto(s) exibido(s)`;
        }

        renderizarTabelaProdutos(tabelaArea, filtrados, (produto) => {
            mostrarFormularioProduto(formularioArea, produto, atualizarDados);
        });
    }

    async function atualizarDados() {
        await carregarProdutosCompletos();
        await carregarDashboard();
    }

    if (busca) busca.oninput = atualizarTabela;
    if (filtroCategoria) filtroCategoria.onchange = atualizarTabela;
    if (filtroEstoque) filtroEstoque.onchange = atualizarTabela;

    if (limparFiltros) {
        limparFiltros.onclick = () => {
            if (busca) busca.value = "";
            if (filtroCategoria) filtroCategoria.value = "";
            if (filtroEstoque) filtroEstoque.value = "";
            atualizarTabela();
        };
    }

    const novoProduto = document.getElementById("novo-produto");

    if (novoProduto) {
        novoProduto.onclick = () => {
            mostrarFormularioProduto(formularioArea, null, atualizarDados);
        };
    }

    atualizarTabela();
}

function renderizarTabelaProdutos(destino, produtos, aoEditar) {
    destino.replaceChildren();

    destino.appendChild(
        criarElemento(
            "p",
            "products-count",
            `${produtos.length} produto(s) encontrado(s)`
        )
    );

    if (!produtos.length) {
        destino.appendChild(
            criarElemento("p", "empty-message", "Nenhum produto encontrado.")
        );
        return;
    }

    const tabela = criarElemento("table", "products-table");
    const cabecalho = criarElemento("thead");
    const linhaCabecalho = criarElemento("tr");
    const corpo = criarElemento("tbody");

    [
        "Produto",
        "Código de barras",
        "Categoria",
        "Preço",
        "Estoque",
        "Ações"
    ].forEach((texto) => {
        linhaCabecalho.appendChild(criarElemento("th", "", texto));
    });

    cabecalho.appendChild(linhaCabecalho);

    produtos.forEach((produto) => {
        const linha = criarElemento("tr");
        const estoque = Number(produto.estoque_atual);
        const celulaEstoque = criarElemento(
            "td",
            Number.isFinite(estoque) && estoque <= 5 ? "stock-low" : "",
            Number.isFinite(estoque) ? String(estoque) : "—"
        );

        linha.append(
            criarElemento("td", "", produto.nome || "—"),
            criarElemento("td", "", produto.codigo_barras || "—"),
            criarElemento("td", "", produto.categoria || "Sem categoria"),
            criarElemento("td", "", formatarPreco(produto.preco_atual)),
            celulaEstoque
        );

        const celulaAcoes = criarElemento("td");
        const editar = criarElemento("button", "btn-secondary", "Editar");

        editar.type = "button";
        editar.addEventListener("click", () => aoEditar(produto));
        celulaAcoes.appendChild(editar);

        linha.appendChild(celulaAcoes);
        corpo.appendChild(linha);
    });

    tabela.append(cabecalho, corpo);

    const tabelaScroll = criarElemento("div", "table-scroll");
    tabelaScroll.appendChild(tabela);
    destino.appendChild(tabelaScroll);
}

function mostrarFormularioProduto(area, produto, aoSalvar) {
    area.replaceChildren();

    const editando = Boolean(produto);
    const formulario = criarElemento("form", "product-form");
    formulario.noValidate = true;

    const titulo = criarElemento(
        "h3",
        "",
        editando ? "Editar produto" : "Cadastrar produto"
    );
    const aviso = criarElemento("p", "form-message");
    aviso.setAttribute("role", "status");

    const campoCodigo = criarCampoFormulario(
        "Código de barras",
        "codigo_barras",
        produto?.codigo_barras || "",
        "text",
        true
    );
    const campoNome = criarCampoFormulario(
        "Nome do produto",
        "nome",
        produto?.nome || "",
        "text",
        true
    );
    const campoCategoria = criarCampoFormulario(
        "Categoria",
        "categoria",
        produto?.categoria || "",
        "text",
        false
    );
    const campoPreco = criarCampoFormulario(
        "Preço atual (R$)",
        "preco_atual",
        produto?.preco_atual ?? "",
        "number",
        true
    );
    const campoEstoque = criarCampoFormulario(
        "Estoque atual",
        "estoque_atual",
        produto?.estoque_atual ?? "",
        "number",
        true
    );

    campoPreco.input.min = "0";
    campoPreco.input.step = "0.01";
    campoEstoque.input.min = "0";
    campoEstoque.input.step = "1";

    if (editando) campoCodigo.input.readOnly = true;

    const botoes = criarElemento("div", "form-actions");
    const salvar = criarElemento(
        "button",
        "btn-primary",
        editando ? "Salvar alterações" : "Cadastrar produto"
    );
    const cancelar = criarElemento("button", "btn-secondary", "Cancelar");

    salvar.type = "submit";
    cancelar.type = "button";
    cancelar.addEventListener("click", () => area.replaceChildren());
    botoes.append(salvar, cancelar);

    formulario.append(
        titulo,
        aviso,
        campoCodigo.container,
        campoNome.container,
        campoCategoria.container,
        campoPreco.container,
        campoEstoque.container,
        botoes
    );

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        aviso.textContent = "";

        const codigo = campoCodigo.input.value.trim();
        const nome = campoNome.input.value.trim();
        const categoria = campoCategoria.input.value.trim();
        const precoTexto = campoPreco.input.value.trim();
        const estoqueTexto = campoEstoque.input.value.trim();

        if (!codigo || !nome || !precoTexto || !estoqueTexto) {
            aviso.textContent = "Preencha todos os campos obrigatórios.";
            return;
        }

        const preco = Number(precoTexto);
        const estoque = Number(estoqueTexto);

        if (!Number.isFinite(preco) || preco < 0) {
            aviso.textContent = "Informe um preço válido e não negativo.";
            return;
        }

        if (!Number.isInteger(estoque) || estoque < 0) {
            aviso.textContent = "O estoque deve ser um inteiro não negativo.";
            return;
        }

        const dados = {
            codigo_barras: codigo,
            nome,
            categoria: categoria || null,
            preco_atual: preco,
            estoque_atual: estoque
        };

        salvar.disabled = true;
        salvar.textContent = "Salvando...";

        try {
            if (editando) {
                delete dados.codigo_barras;
                await enviarDados(
                    `/api/produtos/${encodeURIComponent(produto.codigo_barras)}`,
                    "PUT",
                    dados
                );
            } else {
                await enviarDados("/api/produtos", "POST", dados);
            }

            await dpAviso({
                titulo: editando ? "Produto atualizado!" : "Produto cadastrado!",
                mensagem: editando
                    ? "As informações foram salvas com sucesso."
                    : "O produto foi cadastrado com sucesso.",
                tipo: "sucesso"
            });

            area.replaceChildren();
            await aoSalvar();
        } catch (erro) {
            aviso.textContent = erro.message;
        } finally {
            salvar.disabled = false;
            salvar.textContent = editando
                ? "Salvar alterações"
                : "Cadastrar produto";
        }
    });

    area.appendChild(formulario);
    formulario.scrollIntoView({ behavior: "smooth", block: "start" });
}

function criarCampoFormulario(rotulo, nome, valor, tipo, obrigatorio) {
    const container = criarElemento("label", "form-field");
    const input = criarElemento("input", "form-input");

    container.appendChild(criarElemento("span", "", rotulo));

    input.name = nome;
    input.type = tipo;
    input.value = valor;
    input.required = obrigatorio;

    if (tipo === "text") input.autocomplete = "off";

    container.appendChild(input);
    return { container, input };
}

function mostrarRegistros(destino, registros, tipo) {
    destino.replaceChildren();

    if (!registros.length) {
        destino.textContent = "Nenhum registro encontrado.";
        return;
    }

    registros.forEach((registro) => {
        const grupo = criarElemento("div", "data-row-group");
        const linha = criarElemento("div", "data-row");
        const informacoes = criarElemento("div");
        const nome = criarElemento("strong");
        const detalhes = criarElemento("div", "data-details");
        const valor = criarElemento("div", "data-value");

        if (tipo === "estoque") {
            nome.textContent = registro.nome || "Produto sem nome";
            detalhes.textContent =
                `Código: ${registro.codigo_barras || "—"} · Categoria: ${registro.categoria || "Sem categoria"}`;
            valor.textContent = `Estoque: ${registro.estoque_atual ?? "—"}`;
            informacoes.append(nome, detalhes);
            linha.append(informacoes, valor);
        } else if (tipo === "vendas") {
            renderizarRegistroVenda(
                grupo,
                linha,
                informacoes,
                nome,
                detalhes,
                valor,
                registro
            );
            destino.appendChild(grupo);
            return;
        } else {
            nome.textContent =
                registro.identificador ||
                `Etiqueta #${registro.id_etiqueta ?? "—"}`;
            detalhes.textContent =
                `Produto: ${registro.nome_produto || registro.codigo_barras || "Não informado"}`;
            valor.textContent =
                `${formatarPreco(registro.novo_preco)} · ${registro.status || "Pendente"}`;
            informacoes.append(nome, detalhes);
            linha.append(informacoes, valor);
        }

        grupo.appendChild(linha);
        destino.appendChild(grupo);
    });
}

function renderizarRegistroVenda(
    grupo,
    linha,
    informacoes,
    nome,
    detalhes,
    valor,
    registro
) {
    const status = String(registro.status || "ATIVA").toUpperCase();

    nome.textContent = `Venda #${registro.id_venda ?? "—"}`;
    detalhes.textContent =
        `Data: ${registro.data_hora || "Não informada"} · Status: ${status}`;
    valor.textContent = formatarPreco(registro.valor_total);
    informacoes.append(nome, detalhes);

    const acoes = criarElemento("div", "data-actions");
    const botaoDetalhes = criarElemento(
        "button",
        "btn-secondary",
        "Ver detalhes"
    );
    const painelDetalhes = criarElemento("div", "sale-details");

    botaoDetalhes.type = "button";
    painelDetalhes.hidden = true;

    botaoDetalhes.addEventListener("click", async () => {
        if (!painelDetalhes.hidden) {
            painelDetalhes.hidden = true;
            botaoDetalhes.textContent = "Ver detalhes";
            return;
        }

        painelDetalhes.hidden = false;
        botaoDetalhes.textContent = "Ocultar detalhes";

        if (!painelDetalhes.dataset.carregado) {
            await carregarDetalhesVenda(registro.id_venda, painelDetalhes);
        }
    });

    acoes.appendChild(botaoDetalhes);

    if (registro.id_venda != null) {
        const botaoSegundaVia = criarElemento(
            "button", "btn-secondary", "2ª via da notinha"
        );
        botaoSegundaVia.type = "button";
        botaoSegundaVia.addEventListener("click", async () => {
            // Abrir a janela diretamente no clique evita bloqueio de pop-ups.
            const janela = window.open("", "_blank", "width=420,height=700");
            if (!janela) {
                await dpAviso({
                    titulo: "Impressão bloqueada",
                    mensagem: "Permita pop-ups para abrir a segunda via do comprovante.",
                    tipo: "erro"
                });
                return;
            }
            botaoSegundaVia.disabled = true;
            botaoSegundaVia.textContent = "Preparando...";
            try {
                const venda = await buscarDados(
                    `/api/vendas/${encodeURIComponent(registro.id_venda)}`
                );
                pdvImprimirSegundaVia(venda, janela);
            } catch (erro) {
                janela.close();
                await dpAviso({
                    titulo: "Não foi possível emitir a segunda via",
                    mensagem: erro.message,
                    tipo: "erro"
                });
            } finally {
                botaoSegundaVia.disabled = false;
                botaoSegundaVia.textContent = "2ª via da notinha";
            }
        });
        acoes.appendChild(botaoSegundaVia);
    }

    if (status === "ATIVA" && registro.id_venda != null) {
        const botaoCancelar = criarElemento(
            "button",
            "btn-secondary",
            "Cancelar venda"
        );

        botaoCancelar.type = "button";
        botaoCancelar.addEventListener("click", async () => {
            const confirmar = await dpConfirmar({
                titulo: `Cancelar venda #${registro.id_venda}?`,
                mensagem: "Esta ação cancelará a venda e devolverá os produtos ao estoque.",
                tipo: "perigo",
                textoConfirmar: "Cancelar venda",
                textoCancelar: "Voltar"
            });

            if (!confirmar) return;

            botaoCancelar.disabled = true;
            botaoCancelar.textContent = "Cancelando...";

            try {
                await enviarDados(
                    `/api/vendas/${encodeURIComponent(registro.id_venda)}/cancelar`,
                    "POST",
                    {}
                );

                await dpAviso({
                    titulo: "Venda cancelada!",
                    mensagem: "A venda foi cancelada e o estoque foi restaurado.",
                    tipo: "sucesso"
                });
                dashboardDetalhesCache.clear();
                await carregarSecao("vendas");
                await carregarDashboard();
            } catch (erro) {
                console.error("Erro ao cancelar venda:", erro);
                await dpAviso({
                    titulo: "Erro ao cancelar venda",
                    mensagem: `Não foi possível cancelar a venda: ${erro.message}`,
                    tipo: "erro"
                });
                botaoCancelar.disabled = false;
                botaoCancelar.textContent = "Cancelar venda";
            }
        });

        acoes.appendChild(botaoCancelar);
    }

    linha.append(informacoes, valor, acoes);
    grupo.append(linha, painelDetalhes);
}

async function carregarDetalhesVenda(idVenda, painel) {
    painel.replaceChildren();
    painel.appendChild(
        criarElemento("p", "", "Carregando detalhes da venda...")
    );

    try {
        const venda = await buscarDados(
            `/api/vendas/${encodeURIComponent(idVenda)}`
        );

        painel.replaceChildren();

        const titulo = criarElemento("h3", "", "Detalhes da venda");
        const informacoes = criarElemento("div", "sale-info");

        informacoes.append(
            criarElemento("p", "", `Venda: #${venda.id_venda}`),
            criarElemento(
                "p",
                "",
                `Data: ${venda.data_hora || "Não informada"}`
            ),
            criarElemento("p", "", `Status: ${venda.status || "—"}`)
        );

        if (venda.data_hora_cancelamento) {
            informacoes.appendChild(
                criarElemento(
                    "p",
                    "",
                    `Cancelamento: ${venda.data_hora_cancelamento}`
                )
            );
        }

        if (venda.motivo_cancelamento) {
            informacoes.appendChild(
                criarElemento(
                    "p",
                    "",
                    `Motivo: ${venda.motivo_cancelamento}`
                )
            );
        }

        const tituloItens = criarElemento("h4", "", "Produtos vendidos");
        const listaItens = criarElemento("div", "sale-items");

        if (Array.isArray(venda.itens) && venda.itens.length) {
            venda.itens.forEach((item) => {
                const linhaItem = criarElemento("div", "sale-item");

                linhaItem.append(
                    criarElemento(
                        "strong",
                        "",
                        item.nome || "Produto sem nome"
                    ),
                    criarElemento(
                        "p",
                        "",
                        `Código: ${item.codigo_barras || "—"}`
                    ),
                    criarElemento("p", "", `Quantidade: ${item.quantidade}`),
                    criarElemento(
                        "p",
                        "",
                        `Preço unitário: ${formatarPreco(item.preco_unitario)}`
                    ),
                    criarElemento(
                        "p",
                        "",
                        `Subtotal: ${formatarPreco(item.subtotal)}`
                    )
                );

                listaItens.appendChild(linhaItem);
            });
        } else {
            listaItens.textContent = "Nenhum item encontrado nesta venda.";
        }

        painel.append(
            titulo,
            informacoes,
            tituloItens,
            listaItens,
            criarElemento(
                "h3",
                "sale-total",
                `Total da venda: ${formatarPreco(venda.valor_total)}`
            )
        );

        painel.dataset.carregado = "1";
    } catch (erro) {
        console.error("Erro ao carregar detalhes da venda:", erro);
        painel.replaceChildren();
        painel.appendChild(
            criarElemento(
                "p",
                "error-message",
                `Não foi possível carregar os detalhes: ${erro.message}`
            )
        );
    }
}

function dashboardDataVenda(valor) {
    if (!valor) return null;
    // SQLite normalmente retorna YYYY-MM-DD HH:MM:SS em horário local.
    const texto = String(valor).trim().replace(" ", "T");
    const data = new Date(texto);
    return Number.isNaN(data.getTime()) ? null : data;
}

function dashboardPeriodoDias() {
    const dias = Number(document.getElementById("grafico-periodo")?.value || 7);
    return [7, 30, 90].includes(dias) ? dias : 7;
}

function dashboardVendasPeriodo(vendas) {
    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);
    inicio.setDate(inicio.getDate() - dashboardPeriodoDias() + 1);
    return vendas.filter(venda => {
        if (String(venda.status || "ATIVA").toUpperCase() !== "ATIVA") return false;
        const data = dashboardDataVenda(venda.data_hora);
        return data && data >= inicio && data <= new Date();
    });
}

function configurarFiltrosGraficos() {
    const seletor = document.getElementById("grafico-periodo");
    if (seletor && !seletor.dataset.configurado) {
        seletor.dataset.configurado = "1";
        seletor.addEventListener("change", () => {
            renderizarGraficoVendas(dashboardVendasCache);
            void carregarGraficoProdutosMaisVendidos(dashboardVendasCache);
        });
    }
    window.addEventListener("resize", () => {
        if (!document.getElementById("dashboard-view")?.hidden) {
            renderizarGraficoVendas(dashboardVendasCache);
            renderizarGraficoProdutosMaisVendidos(dashboardUltimosProdutos);
        }
    });
}

function dashboardPrepararCanvas(canvas) {
    if (!canvas) return null;
    const largura = canvas.clientWidth;
    const altura = canvas.clientHeight;
    if (!largura || !altura) return null;
    const escala = window.devicePixelRatio || 1;
    canvas.width = Math.round(largura * escala);
    canvas.height = Math.round(altura * escala);
    const contexto = canvas.getContext("2d");
    if (!contexto) return null;
    contexto.setTransform(escala, 0, 0, escala, 0, 0);
    contexto.clearRect(0, 0, largura, altura);
    return { contexto, largura, altura };
}

function renderizarGraficoVendas(vendas) {
    const ativas = vendas.filter(v => String(v.status || "ATIVA").toUpperCase() === "ATIVA");
    const total = ativas.reduce((soma, v) => soma + (Number(v.valor_total) || 0), 0);
    atualizarTexto("faturamento-total", formatarPreco(total));
    atualizarTexto("ticket-medio", formatarPreco(ativas.length ? total / ativas.length : 0));
    const canvas = document.getElementById("grafico-vendas");
    const mensagem = document.getElementById("grafico-vendas-mensagem");
    const area = dashboardPrepararCanvas(canvas);
    if (!area) return;
    const { contexto: ctx, largura, altura } = area;
    const periodo = dashboardPeriodoDias();
    const porDia = new Map();
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    for (let i = periodo - 1; i >= 0; i--) {
        const dia = new Date(hoje);
        dia.setDate(hoje.getDate() - i);
        const chave = `${dia.getFullYear()}-${String(dia.getMonth()+1).padStart(2,"0")}-${String(dia.getDate()).padStart(2,"0")}`;
        porDia.set(chave, 0);
    }
    dashboardVendasPeriodo(vendas).forEach(v => {
        const data = dashboardDataVenda(v.data_hora);
        const chave = `${data.getFullYear()}-${String(data.getMonth()+1).padStart(2,"0")}-${String(data.getDate()).padStart(2,"0")}`;
        if (porDia.has(chave)) porDia.set(chave, porDia.get(chave) + (Number(v.valor_total) || 0));
    });
    const dias = [...porDia.keys()];
    const valores = [...porDia.values()];
    const maior = Math.max(1, ...valores);
    const margem = { esquerda: 54, direita: 14, topo: 20, baixo: 35 };
    const w = Math.max(1, largura - margem.esquerda - margem.direita);
    const h = Math.max(1, altura - margem.topo - margem.baixo);
    const corTexto = getComputedStyle(document.body).color || "#65748b";
    ctx.font = "11px Segoe UI, Arial";
    for (let i = 0; i <= 4; i++) {
        const y = margem.topo + h * i / 4;
        ctx.strokeStyle = "rgba(130,145,170,.22)";
        ctx.beginPath(); ctx.moveTo(margem.esquerda, y); ctx.lineTo(largura - margem.direita, y); ctx.stroke();
        ctx.textAlign = "right"; ctx.fillStyle = corTexto;
        ctx.fillText((maior * (4-i)/4).toLocaleString("pt-BR", {notation:"compact",maximumFractionDigits:1}), margem.esquerda-8,y+4);
    }
    dashboardGraficoPontos = valores.map((valor, i) => ({
        x: margem.esquerda + w * i / Math.max(1, dias.length-1),
        y: margem.topo + h * (1-valor/maior), valor, dia: dias[i]
    }));
    ctx.beginPath();
    dashboardGraficoPontos.forEach((p,i) => i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y));
    ctx.strokeStyle = "#1264b5"; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.stroke();
    const intervalo = Math.max(1,Math.ceil(dias.length/7));
    dashboardGraficoPontos.forEach((p,i) => {
        if (periodo === 7 || i % intervalo === 0 || i === dias.length-1) {
            ctx.beginPath(); ctx.arc(p.x,p.y,3,0,Math.PI*2); ctx.fillStyle="#24c5dd"; ctx.fill();
            ctx.fillStyle=corTexto; ctx.textAlign="center";
            ctx.fillText(`${p.dia.slice(8,10)}/${p.dia.slice(5,7)}`,p.x,altura-10);
        }
    });
    if (mensagem) mensagem.textContent = "Passe o cursor pelo gráfico para consultar os valores diários.";
    if (canvas && !canvas.dataset.interativo) {
        canvas.dataset.interativo="1";
        canvas.addEventListener("mousemove", evento => {
            if (!dashboardGraficoPontos.length) return;
            const rect=canvas.getBoundingClientRect();
            const x=evento.clientX-rect.left;
            const ponto=dashboardGraficoPontos.reduce((a,b) => Math.abs(a.x-x)<Math.abs(b.x-x)?a:b);
            if (mensagem) mensagem.textContent=`${ponto.dia.slice(8,10)}/${ponto.dia.slice(5,7)}/${ponto.dia.slice(0,4)}: ${formatarPreco(ponto.valor)}`;
        });
        canvas.addEventListener("mouseleave", () => {
            if (mensagem) mensagem.textContent="Passe o cursor pelo gráfico para consultar os valores diários.";
        });
    }
}

let dashboardUltimosProdutos = [];
async function carregarGraficoProdutosMaisVendidos(vendas) {
    const numero = ++dashboardProdutosRequisicao;
    const mensagem = document.getElementById("grafico-produtos-mensagem");
    const filtradas = dashboardVendasPeriodo(vendas);
    if (mensagem) mensagem.textContent = "Calculando produtos mais vendidos...";
    const acumulado = new Map();
    // A API de vendas fornece os itens pelo endpoint de detalhes de cada venda.
    // Cache local evita repetir consultas de vendas já consultadas.
    const pendentes = filtradas.filter(v => v.id_venda != null && !dashboardDetalhesCache.has(String(v.id_venda)));
    for (let i=0; i<pendentes.length; i+=8) {
        const lote=pendentes.slice(i,i+8);
        await Promise.all(lote.map(async v => {
            try {
                const detalhes=await buscarDados(`/api/vendas/${encodeURIComponent(v.id_venda)}`);
                dashboardDetalhesCache.set(String(v.id_venda), detalhes);
            } catch (erro) {
                console.warn("Falha ao consultar itens da venda", v.id_venda, erro);
            }
        }));
        if (numero !== dashboardProdutosRequisicao) return;
    }
    let falhas=0;
    filtradas.forEach(v => {
        const detalhe=dashboardDetalhesCache.get(String(v.id_venda));
        if (!detalhe) {falhas++;return;}
        (Array.isArray(detalhe.itens)?detalhe.itens:[]).forEach(item => {
            const nome=String(item.nome || item.codigo_barras || "Produto sem nome");
            const chave=String(item.codigo_barras || nome);
            const anterior=acumulado.get(chave) || {nome,quantidade:0};
            anterior.quantidade+=Number(item.quantidade)||0;
            acumulado.set(chave,anterior);
        });
    });
    if (numero !== dashboardProdutosRequisicao) return;
    dashboardUltimosProdutos=[...acumulado.values()].sort((a,b)=>b.quantidade-a.quantidade).slice(0,5);
    renderizarGraficoProdutosMaisVendidos(dashboardUltimosProdutos);
    if (mensagem) mensagem.textContent = falhas
        ? `Dados parciais: não foi possível consultar ${falhas} venda(s).`
        : dashboardUltimosProdutos.length ? "Top 5 por unidades vendidas no período." : "Nenhuma venda com itens neste período.";
}

function renderizarGraficoProdutosMaisVendidos(produtos) {
    const area=dashboardPrepararCanvas(document.getElementById("grafico-produtos-mais-vendidos"));
    if (!area) return;
    const {contexto:ctx,largura,altura}=area;
    const corTexto=getComputedStyle(document.body).color || "#65748b";
    if (!produtos.length) {
        ctx.fillStyle=corTexto;ctx.font="13px Segoe UI, Arial";ctx.textAlign="center";
        ctx.fillText("Sem dados disponíveis",largura/2,altura/2);return;
    }
    const margem=12;
    const max=Math.max(1,...produtos.map(p=>p.quantidade));
    const alturaLinha=Math.min(55,(altura-2*margem)/produtos.length);
    const espacoRotulo=Math.min(160,Math.max(95,largura*.32));
    produtos.forEach((produto,i)=>{
        const y=margem+i*alturaLinha;
        ctx.fillStyle=corTexto;ctx.textAlign="left";ctx.font="12px Segoe UI, Arial";
        let nome=produto.nome;
        while(nome.length>3 && ctx.measureText(nome).width>espacoRotulo-10) nome=nome.slice(0,-2)+"…";
        ctx.fillText(nome,margem,y+alturaLinha*.55);
        const x=margem+espacoRotulo;
        const larguraBarra=Math.max(0,largura-x-55);
        ctx.fillStyle="rgba(130,145,170,.15)";
        ctx.fillRect(x,y+alturaLinha*.2,larguraBarra,alturaLinha*.5);
        ctx.fillStyle=i===0?"#1264b5":"#24c5dd";
        ctx.fillRect(x,y+alturaLinha*.2,larguraBarra*produto.quantidade/max,alturaLinha*.5);
        ctx.fillStyle=corTexto;ctx.textAlign="right";
        ctx.fillText(String(produto.quantidade),largura-margem,y+alturaLinha*.55);
    });
}

function configurarCaixaRapido() {
    const botao = document.getElementById("pdv-alternar-rapido");
    const indicador = document.getElementById("pdv-modo-indicador");
    const view = document.getElementById("caixa-view");
    if (!botao || !view) {
        console.warn("Caixa Rápido: botão ou seção do PDV não encontrados.");
        return;
    }

    function atualizarModo(ativo) {
        document.body.classList.toggle("caixa-rapido", ativo);
        botao.setAttribute("aria-pressed", String(ativo));
        botao.textContent = ativo ? "✕ Sair do Caixa Rápido" : "⚡ Ativar Caixa Rápido";
        if (indicador) indicador.textContent = ativo ? "⚡ CAIXA RÁPIDO ATIVO" : "Modo normal";
        if (ativo) document.getElementById("pdv-busca")?.focus();
    }

    botao.addEventListener("click", () => {
        atualizarModo(!document.body.classList.contains("caixa-rapido"));
    });

    document.addEventListener("keydown", (evento) => {
        if (view.hidden || evento.repeat || evento.isComposing) return;
        if (evento.ctrlKey || evento.metaKey) return;

        const tecla = evento.key.toLowerCase();
        const buscar = !evento.altKey && tecla === "f2"
            || evento.altKey && tecla === "q" && !evento.shiftKey;
        const finalizarAtalho = !evento.altKey && tecla === "f4"
            || evento.altKey && tecla === "enter" && !evento.shiftKey;

        if (buscar) {
            evento.preventDefault();
            evento.stopPropagation();
            const campo = document.getElementById("pdv-busca");
            if (campo) {
                campo.focus();
                campo.select();
            }
            return;
        }

        if (finalizarAtalho) {
            evento.preventDefault();
            evento.stopPropagation();
            const finalizar = document.getElementById("pdv-finalizar");
            const modal = document.getElementById("pdv-modal-confirmacao");
            const modalAberto = modal && !modal.hidden;
            if (finalizar && !finalizar.disabled && !modalAberto) {
                finalizar.click();
            }
            return;
        }

        if (tecla === "escape" && !evento.altKey && document.body.classList.contains("caixa-rapido")) {
            // Verifica os overlays, não os diálogos internos: um diálogo pode
            // parecer visível no CSS mesmo com o elemento pai oculto.
            const modalVenda = document.getElementById("pdv-modal-confirmacao");
            const modalSistema = document.getElementById("dynaprice-dialogo");
            const modalAberto = [modalVenda, modalSistema].some(
                overlay => overlay && !overlay.hidden && getComputedStyle(overlay).display !== "none"
            );
            if (!modalAberto) {
                evento.preventDefault();
                evento.stopPropagation();
                atualizarModo(false);
            }
        }
    }, true);
}

function renderizarAlertasDashboard(estoque, etiquetas) {
    const destino = document.getElementById("alertas-dashboard");
    if (!destino) return;

    destino.replaceChildren();

    const produtosBaixos = obterLista(estoque, "produtos");
    const pendentes = obterLista(etiquetas, "atualizacoes");
    const alertas = [];

    if (produtosBaixos.length) {
        alertas.push({
            titulo: `${produtosBaixos.length} produto(s) com estoque baixo`,
            descricao: "Confira a tela Estoque para identificar os produtos.",
            simbolo: "!",
            classe: ""
        });
    }

    if (pendentes.length) {
        alertas.push({
            titulo: `${pendentes.length} atualização(ões) pendente(s)`,
            descricao: "Existem etiquetas aguardando processamento.",
            simbolo: "↻",
            classe: "info"
        });
    }

    if (!alertas.length) {
        const linha = criarElemento("div", "alert-item");
        const icone = criarElemento("div", "alert-icon info", "✓");
        const informacoes = criarElemento("div");

        informacoes.append(
            criarElemento("strong", "", "Nenhum alerta encontrado"),
            criarElemento(
                "p",
                "",
                "Não foram encontrados alertas nas consultas realizadas."
            )
        );

        linha.append(icone, informacoes);
        destino.appendChild(linha);
        return;
    }

    alertas.forEach((alerta) => {
        const linha = criarElemento("div", "alert-item");
        const icone = criarElemento(
            "div",
            `alert-icon ${alerta.classe}`,
            alerta.simbolo
        );
        const informacoes = criarElemento("div");

        informacoes.append(
            criarElemento("strong", "", alerta.titulo),
            criarElemento("p", "", alerta.descricao)
        );

        linha.append(icone, informacoes);
        destino.appendChild(linha);
    });
}

function pdvMoeda(valor) {
    return formatarPreco(valor);
}

async function pdvInicializar() {
    const busca = document.getElementById("pdv-busca");
    const limpar = document.getElementById("pdv-limpar");
    const finalizar = document.getElementById("pdv-finalizar");

    if (!busca || !limpar || !finalizar) return;

    if (!busca.dataset.pdvAtivo) {
        busca.dataset.pdvAtivo = "1";
        busca.addEventListener("input", pdvMostrarProdutos);

        busca.addEventListener("keydown", (evento) => {
            if (evento.key !== "Enter") return;

            evento.preventDefault();

            const codigo = busca.value.trim();
            if (!codigo) return;

            const produto = pdvProdutos.find(
                (item) => String(item.codigo_barras) === codigo
            );

            if (produto) {
                pdvAdicionar(produto);
                busca.value = "";
                pdvMostrarProdutos();
            }
        });

        limpar.addEventListener("click", () => {
            pdvCarrinho = [];
            pdvMensagem("");
            pdvMostrarCarrinho();
        });

        finalizar.addEventListener("click", pdvFinalizarVenda);
    }

    await pdvCarregarProdutos();
    pdvMostrarCarrinho();
    busca.focus();
}

async function pdvCarregarProdutos() {
    const resultados = document.getElementById("pdv-resultados");
    if (!resultados) return;

    resultados.textContent = "Carregando produtos...";

    try {
        const resposta = await buscarDados("/api/produtos");
        pdvProdutos = obterLista(resposta, "produtos");
        pdvMostrarProdutos();
    } catch (erro) {
        console.error("Erro ao carregar produtos do PDV:", erro);
        resultados.textContent = "Não foi possível carregar os produtos.";
    }
}

function pdvMostrarProdutos() {
    const resultados = document.getElementById("pdv-resultados");
    const busca = document.getElementById("pdv-busca");

    if (!resultados || !busca) return;

    resultados.replaceChildren();

    const termo = busca.value.trim().toLocaleLowerCase("pt-BR");
    const encontrados = pdvProdutos.filter((produto) => {
        const nome = String(produto.nome || "").toLocaleLowerCase("pt-BR");
        const codigo = String(produto.codigo_barras || "").toLowerCase();

        return nome.includes(termo) || codigo.includes(termo);
    }).slice(0, 30);

    if (!encontrados.length) {
        resultados.textContent = "Nenhum produto encontrado.";
        return;
    }

    encontrados.forEach((produto) => {
        const linha = criarElemento("div", "pdv-product");
        const info = criarElemento("div", "pdv-product-info");
        const nome = criarElemento("strong", "", produto.nome || "Sem nome");
        const detalhe = criarElemento(
            "span",
            "",
            `Código: ${produto.codigo_barras || "—"} · ${pdvMoeda(produto.preco_atual)} · Estoque: ${produto.estoque_atual ?? "—"}`
        );
        const botao = criarElemento("button", "secondary-button", "Adicionar");

        botao.type = "button";
        botao.disabled = Number(produto.estoque_atual) <= 0;
        botao.addEventListener("click", () => pdvAdicionar(produto));

        info.append(nome, detalhe);
        linha.append(info, botao);
        resultados.appendChild(linha);
    });
}

function pdvMensagem(texto) {
    atualizarTexto("pdv-mensagem", texto);
}

function pdvAdicionar(produto) {
    const estoque = Number(produto.estoque_atual);
    const codigo = String(produto.codigo_barras);
    const existente = pdvCarrinho.find(
        (item) => item.codigo_barras === codigo
    );
    const quantidadeAtual = existente ? existente.quantidade : 0;

    if (!Number.isInteger(estoque) || estoque <= quantidadeAtual) {
        pdvMensagem("Quantidade maior que o estoque disponível.");
        return;
    }

    if (existente) {
        existente.quantidade++;
    } else {
        pdvCarrinho.push({
            codigo_barras: codigo,
            nome: produto.nome,
            preco: Number(produto.preco_atual),
            estoque,
            quantidade: 1
        });
    }

    pdvMensagem("");
    pdvMostrarCarrinho();
}

function pdvMostrarCarrinho() {
    const area = document.getElementById("pdv-carrinho");
    if (!area) return;

    area.replaceChildren();

    if (!pdvCarrinho.length) {
        area.textContent = "Nenhum produto adicionado.";
    }

    pdvCarrinho.forEach((item) => {
        const linha = criarElemento("div", "pdv-cart-item");
        const info = criarElemento("div", "pdv-product-info");
        const nome = criarElemento("strong", "", item.nome);
        const detalhe = criarElemento(
            "span",
            "",
            `${item.quantidade} × ${pdvMoeda(item.preco)} = ${pdvMoeda(item.quantidade * item.preco)}`
        );
        const acoes = criarElemento("div", "pdv-cart-actions");
        const menos = criarElemento("button", "secondary-button", "−");
        const mais = criarElemento("button", "secondary-button", "+");
        const remover = criarElemento("button", "secondary-button", "Remover");

        menos.type = "button";
        menos.setAttribute("aria-label", `Diminuir ${item.nome}`);
        menos.addEventListener("click", () => {
            if (item.quantidade > 1) {
                item.quantidade--;
            } else {
                pdvCarrinho = pdvCarrinho.filter((outro) => outro !== item);
            }

            pdvMostrarCarrinho();
        });

        mais.type = "button";
        mais.disabled = item.quantidade >= item.estoque;
        mais.setAttribute("aria-label", `Aumentar ${item.nome}`);
        mais.addEventListener("click", () => {
            if (item.quantidade < item.estoque) {
                item.quantidade++;
                pdvMostrarCarrinho();
            }
        });

        remover.type = "button";
        remover.addEventListener("click", () => {
            pdvCarrinho = pdvCarrinho.filter((outro) => outro !== item);
            pdvMostrarCarrinho();
        });

        info.append(nome, detalhe);
        acoes.append(menos, mais, remover);
        linha.append(info, acoes);
        area.appendChild(linha);
    });

    const total = pdvCarrinho.reduce(
        (soma, item) => soma + item.preco * item.quantidade,
        0
    );

    atualizarTexto("pdv-total", pdvMoeda(total));

    const finalizar = document.getElementById("pdv-finalizar");
    if (finalizar) {
        finalizar.disabled =
            pdvCarrinho.length === 0 || pdvVendaEmAndamento;
    }
}

async function pdvFinalizarVenda() {
    const finalizar = document.getElementById("pdv-finalizar");

    if (pdvVendaEmAndamento || !pdvCarrinho.length) {
        pdvMensagem("Adicione produtos antes de finalizar a venda.");
        return;
    }

    const totalVenda = pdvCarrinho.reduce(
        (total, item) => total + Number(item.preco) * Number(item.quantidade), 0
    );
    const quantidadeItens = pdvCarrinho.reduce(
        (total, item) => total + Number(item.quantidade), 0
    );

    // Bloqueia tentativas paralelas enquanto o operador confirma.
    pdvVendaEmAndamento = true;
    if (finalizar) finalizar.disabled = true;
    const pagamento = await pdvConfirmarVendaModal(quantidadeItens, totalVenda);
    if (!pagamento) {
        pdvVendaEmAndamento = false;
        pdvMostrarCarrinho();
        return;
    }

    pdvMensagem("Registrando venda...");

    try {
        const resposta = await enviarDados("/api/vendas", "POST", {
            itens: pdvCarrinho.map((item) => ({
                codigo_barras: item.codigo_barras,
                quantidade: item.quantidade
            }))
        });

        dashboardDetalhesCache.clear();
        const itensComprovante = pdvCarrinho.map((item) => ({ ...item }));
        pdvCarrinho = [];
        pdvMostrarCarrinho();
        pdvImprimirComprovante(resposta, itensComprovante, pagamento);

        pdvMensagem(
            `Venda #${resposta.id_venda} registrada com sucesso! Total: ${pdvMoeda(resposta.valor_total)}`
        );

        await pdvCarregarProdutos();
        await carregarDashboard();
    } catch (erro) {
        console.error("Erro ao finalizar venda:", erro);
        pdvMensagem(`Não foi possível concluir a venda: ${erro.message}`);
    } finally {
        pdvVendaEmAndamento = false;
        pdvMostrarCarrinho();
    }
}


// Inteligência Artificial: análise sob demanda, sem atualização automática de preços.
async function carregarTelaIA() {
    const seletor = document.getElementById("ia-produto");
    const botao = document.getElementById("ia-analisar");
    const mensagem = document.getElementById("ia-mensagem");
    if (!seletor || !botao || !mensagem) return;

    mensagem.textContent = "Carregando produtos...";
    botao.disabled = true;
    try {
        const resposta = await buscarDados("/api/produtos");
        const produtos = obterLista(resposta, "produtos");
        configurarPromocaoIA(produtos);
        const selecaoAnterior = seletor.value;
        seletor.replaceChildren();
        const inicial = document.createElement("option");
        inicial.value = "";
        inicial.textContent = "Selecione um produto";
        seletor.appendChild(inicial);
        for (const produto of produtos) {
            const opcao = document.createElement("option");
            opcao.value = String(produto.id_produto);
            opcao.textContent = `${produto.nome} — ${formatarPreco(produto.preco_atual)}`;
            seletor.appendChild(opcao);
        }
        if (produtos.some(p => String(p.id_produto) === selecaoAnterior)) {
            seletor.value = selecaoAnterior;
        }
        mensagem.textContent = produtos.length
            ? "Escolha um produto e clique em Analisar com IA."
            : "Nenhum produto ativo encontrado.";
        botao.disabled = !produtos.length;
    } catch (erro) {
        mensagem.textContent = `Erro ao carregar produtos: ${erro.message}`;
    }

    if (!botao.dataset.iaConfigurada) {
        botao.addEventListener("click", analisarProdutoIA);
        botao.dataset.iaConfigurada = "1";
    }
    await inicializarHistoricoIA();
}

async function analisarProdutoIA() {
    const seletor = document.getElementById("ia-produto");
    const botao = document.getElementById("ia-analisar");
    const mensagem = document.getElementById("ia-mensagem");
    const resultado = document.getElementById("ia-resultado");
    const id = Number(seletor?.value);
    if (!Number.isInteger(id) || id <= 0) {
        mensagem.textContent = "Selecione um produto válido.";
        return;
    }

    botao.disabled = true;
    resultado.hidden = true;
    document.getElementById("ia-decisao").hidden = true;
    const modo = document.getElementById("ia-modo");
    if (modo) modo.disabled = true;
    mensagem.textContent = "Analisando produto...";
    try {
        const dados = await enviarDados(`/api/ia/produtos/${id}/analisar`, "POST", {
            modo_administrador: modo?.value === "admin"
        });
        const aviso = document.getElementById("ia-aviso-resultado");
        aviso.textContent = dados.aviso || "";
        aviso.hidden = !dados.aviso;
        atualizarTexto("ia-preco-atual", formatarPreco(dados.preco_atual));
        atualizarTexto("ia-preco-sugerido", formatarPreco(dados.preco_sugerido));
        atualizarTexto("ia-demanda", `${dados.demanda_prevista} unidade(s)`);
        atualizarTexto("ia-confianca", `${(Number(dados.confianca) * 100).toFixed(0)}%`);
        atualizarTexto("ia-variacao", `${Number(dados.variacao_percentual).toFixed(2)}%`);
        atualizarTexto("ia-situacao", String(dados.situacao ?? "—").replaceAll("_", " "));
        atualizarTexto("ia-motivo", dados.motivo ?? "Sem justificativa disponível.");
        atualizarTexto("ia-id-analise", dados.id_analise ?? "—");
        resultado.hidden = false;
        configurarDecisaoIA(dados);
        mensagem.textContent = "Análise concluída. Nenhum preço foi alterado.";
        await carregarHistoricoIA();
    } catch (erro) {
        mensagem.textContent = `Não foi possível analisar: ${erro.message}`;
    } finally {
        if (modo) modo.disabled = false;
        botao.disabled = false;
    }
}


let historicoIAInicializado = false;

async function inicializarHistoricoIA() {
    const filtro = document.getElementById("ia-filtro-historico");
    const atualizar = document.getElementById("ia-atualizar-historico");
    if (!filtro || !atualizar) return;

    if (!historicoIAInicializado) {
        filtro.addEventListener("change", carregarHistoricoIA);
        atualizar.addEventListener("click", carregarHistoricoIA);
        historicoIAInicializado = true;
    }

    try {
        const resposta = await buscarDados("/api/produtos");
        const produtos = obterLista(resposta, "produtos");
        const selecionado = filtro.value;
        filtro.replaceChildren();
        const todos = document.createElement("option");
        todos.value = "";
        todos.textContent = "Todos os produtos";
        filtro.appendChild(todos);

        for (const produto of produtos) {
            const opcao = document.createElement("option");
            opcao.value = String(produto.id_produto);
            opcao.textContent = produto.nome;
            filtro.appendChild(opcao);
        }
        if (produtos.some(produto => String(produto.id_produto) === selecionado)) {
            filtro.value = selecionado;
        }
    } catch (erro) {
        console.error("Erro ao carregar filtro do histórico:", erro);
    }
    await carregarHistoricoIA();
}

async function carregarHistoricoIA() {
    const filtro = document.getElementById("ia-filtro-historico");
    const corpo = document.getElementById("ia-historico-corpo");
    const mensagem = document.getElementById("ia-historico-mensagem");
    if (!corpo || !mensagem) return;

    mensagem.textContent = "Carregando histórico...";
    corpo.replaceChildren();

    try {
        const parametros = new URLSearchParams();
        if (filtro?.value) parametros.set("id_produto", filtro.value);
        const url = "/api/ia/historico" + (parametros.size ? `?${parametros}` : "");
        const registros = await buscarDados(url);
        if (!Array.isArray(registros)) throw new Error("Formato de resposta inválido.");

        if (registros.length === 0) {
            const celula = corpo.insertRow().insertCell();
            celula.colSpan = 7;
            celula.textContent = "Nenhuma análise encontrada.";
        }

        for (const registro of registros) {
            const linha = corpo.insertRow();
            let data = "—";
            if (registro.data_hora) {
                const instante = new Date(String(registro.data_hora).replace(" ", "T") + "Z");
                data = Number.isNaN(instante.getTime())
                    ? String(registro.data_hora)
                    : instante.toLocaleString("pt-BR");
            }
            const confianca = registro.confianca == null
                ? "—"
                : `${(Number(registro.confianca) * 100).toFixed(0)}%`;
            const preco = valor => valor == null ? "—" : formatarPreco(valor);
            const valores = [
                data,
                registro.produto,
                registro.demanda,
                preco(registro.preco_analisado),
                preco(registro.preco_recomendado),
                confianca,
                registro.decisao === "APROVADA" ? "Aprovada" : registro.decisao === "REJEITADA" ? "Rejeitada" : "Pendente"
            ];
            for (const valor of valores) {
                linha.insertCell().textContent = String(valor ?? "—");
            }
        }
        mensagem.textContent = `${registros.length} análise(s) encontrada(s).`;
    } catch (erro) {
        mensagem.textContent = `Erro ao carregar histórico: ${erro.message}`;
    }
}


let analiseAtualIA = null;

function configurarDecisaoIA(dados) {
    const painel = document.getElementById("ia-decisao");
    const aprovar = document.getElementById("ia-aprovar");
    const rejeitar = document.getElementById("ia-rejeitar");
    const status = document.getElementById("ia-decisao-status");
    if (!painel || !aprovar || !rejeitar || !status) return;

    analiseAtualIA = dados;
    painel.hidden = false;
    status.textContent = "A aprovação altera o preço cadastrado e pode gerar uma atualização de etiqueta.";
    const valido = Number.isInteger(Number(dados.id_analise)) && Number(dados.id_analise) > 0;
    const diferente = Math.round(Number(dados.preco_atual) * 100) !== Math.round(Number(dados.preco_sugerido) * 100);
    aprovar.disabled = !valido || !diferente;
    rejeitar.disabled = !valido;
    if (!diferente) status.textContent = "Preço sugerido igual ao atual. Não há alteração para aprovar.";

    if (!valido) {
        status.textContent = "Análise sem registro: somente para consulta, sem aprovação ou rejeição.";
    }
    aprovar.onclick = () => decidirPrecoIA("aprovar");
    rejeitar.onclick = () => decidirPrecoIA("rejeitar");
}

async function decidirPrecoIA(acao) {
    if (!analiseAtualIA) return;
    const id = Number(analiseAtualIA.id_analise);
    if (!Number.isInteger(id) || id <= 0) return;
    const aprovar = document.getElementById("ia-aprovar");
    const rejeitar = document.getElementById("ia-rejeitar");
    const status = document.getElementById("ia-decisao-status");
    const descricao = acao === "aprovar"
        ? `Confirmar a alteração do preço de ${formatarPreco(analiseAtualIA.preco_atual)} para ${formatarPreco(analiseAtualIA.preco_sugerido)}?`
        : "Confirmar a rejeição desta recomendação?";
    const confirmado = await dpConfirmar({
        titulo: acao === "aprovar" ? "Aprovar preço sugerido?" : "Rejeitar recomendação?",
        mensagem: acao === "aprovar"
            ? descricao
            : "A recomendação será rejeitada e o preço do produto permanecerá inalterado.",
        tipo: acao === "aprovar" ? "info" : "info",
        textoConfirmar: acao === "aprovar" ? "Aprovar preço" : "Confirmar rejeição",
        textoCancelar: "Voltar"
    });
    if (!confirmado) return;
    aprovar.disabled = true;
    rejeitar.disabled = true;
    status.textContent = "Registrando decisão...";
    try {
        const resposta = await enviarDados(`/api/ia/analises/${id}/${acao}`, "POST", {});
        status.textContent = resposta.mensagem || "Decisão registrada.";
        const painelDecisao = document.getElementById("ia-decisao");
        if (painelDecisao) painelDecisao.hidden = true;
        analiseAtualIA = null;
        await carregarHistoricoIA();
        if (acao === "aprovar") {
            await carregarTelaIA();
        }
    } catch (erro) {
        status.textContent = `Não foi possível registrar a decisão: ${erro.message}`;
        aprovar.disabled = acao === "aprovar" && Math.round(Number(analiseAtualIA.preco_atual) * 100) === Math.round(Number(analiseAtualIA.preco_sugerido) * 100);
        rejeitar.disabled = false;
    }
}


function pdvConfirmarVendaModal(quantidade, total) {
    return new Promise((resolver) => {
        const modal = document.getElementById("pdv-modal-confirmacao");
        const confirmar = document.getElementById("pdv-modal-confirmar");
        const cancelar = document.getElementById("pdv-modal-cancelar");
        const fechar = document.getElementById("pdv-modal-fechar");
        const forma = document.getElementById("pdv-forma-pagamento");
        const campoDinheiro = document.getElementById("pdv-campo-dinheiro");
        const recebido = document.getElementById("pdv-valor-recebido");
        const aviso = document.getElementById("pdv-pagamento-aviso");
        if (![modal, confirmar, cancelar, fechar, forma, campoDinheiro, recebido, aviso].every(Boolean)) {
            pdvMensagem("A janela de pagamento não está disponível.");
            resolver(null);
            return;
        }
        const centavos = (valor) => Math.round(Number(valor) * 100);
        const totalCentavos = centavos(total);
        atualizarTexto("pdv-modal-itens", quantidade);
        atualizarTexto("pdv-modal-subtotal", pdvMoeda(total));
        atualizarTexto("pdv-modal-total", pdvMoeda(total));
        forma.value = "dinheiro";
        recebido.value = "";
        aviso.textContent = "Informe o valor recebido para continuar.";
        const focoAnterior = document.activeElement;
        modal.hidden = false;
        let concluido = false;
        function atualizarPagamento() {
            const dinheiro = forma.value === "dinheiro";
            campoDinheiro.hidden = !dinheiro;
            const valor = recebido.value.trim() === "" ? NaN : Number(recebido.value);
            const valido = Number.isFinite(valor) && valor >= 0 && centavos(valor) >= totalCentavos;
            const troco = dinheiro && valido ? (centavos(valor) - totalCentavos) / 100 : 0;
            atualizarTexto("pdv-troco", pdvMoeda(troco));
            confirmar.disabled = dinheiro && !valido;
            if (dinheiro) {
                aviso.textContent = !Number.isFinite(valor) ? "Informe o valor recebido." :
                    !valido ? "O valor recebido deve cobrir o total da venda." : "Troco calculado automaticamente.";
            } else {
                aviso.textContent = "Confirme o recebimento no meio de pagamento antes de finalizar. Este sistema não processa cobranças.";
            }
        }
        function concluir(resultado) {
            if (concluido) return;
            concluido = true;
            modal.hidden = true;
            confirmar.removeEventListener("click", confirmarVenda);
            cancelar.removeEventListener("click", cancelarVenda);
            fechar.removeEventListener("click", cancelarVenda);
            forma.removeEventListener("change", atualizarPagamento);
            recebido.removeEventListener("input", atualizarPagamento);
            modal.removeEventListener("click", clicarFora);
            document.removeEventListener("keydown", pressionarTecla);
            confirmar.disabled = false;
            if (focoAnterior && typeof focoAnterior.focus === "function") focoAnterior.focus();
            resolver(resultado);
        }
        function confirmarVenda() {
            if (confirmar.disabled) return;
            const dinheiro = forma.value === "dinheiro";
            const valorRecebido = dinheiro ? Number(recebido.value) : total;
            concluir({
                forma: forma.value,
                recebido: valorRecebido,
                troco: dinheiro ? (centavos(valorRecebido) - totalCentavos) / 100 : 0
            });
        }
        function cancelarVenda() { concluir(null); }
        function clicarFora(evento) { if (evento.target === modal) cancelarVenda(); }
        function pressionarTecla(evento) {
            if (evento.key === "Escape") { evento.preventDefault(); cancelarVenda(); }
            if (evento.key === "Tab") {
                const elementos = [...modal.querySelectorAll("button:not(:disabled), select:not(:disabled), input:not(:disabled)")]
                    .filter((el) => el.getClientRects().length);
                if (!elementos.length) return;
                const primeiro = elementos[0], ultimo = elementos[elementos.length - 1];
                if (evento.shiftKey && document.activeElement === primeiro) {
                    evento.preventDefault(); ultimo.focus();
                } else if (!evento.shiftKey && document.activeElement === ultimo) {
                    evento.preventDefault(); primeiro.focus();
                }
            }
        }
        confirmar.addEventListener("click", confirmarVenda);
        cancelar.addEventListener("click", cancelarVenda);
        fechar.addEventListener("click", cancelarVenda);
        forma.addEventListener("change", atualizarPagamento);
        recebido.addEventListener("input", atualizarPagamento);
        modal.addEventListener("click", clicarFora);
        document.addEventListener("keydown", pressionarTecla);
        atualizarPagamento();
        forma.focus();
    });
}

function pdvImprimirComprovante(venda, itens, pagamento) {
    const janela = window.open("", "_blank", "width=420,height=700");
    if (!janela) {
        pdvMensagem("Venda registrada, mas o navegador bloqueou o comprovante. Permita pop-ups para imprimir.");
        return;
    }
    const escapar = (valor) => String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[caractere]);
    const nomes = { dinheiro: "Dinheiro", pix: "PIX", debito: "Cartão de débito", credito: "Cartão de crédito" };
    const linhas = itens.map((item) => `<tr><td>${escapar(item.nome)}</td><td>${escapar(item.quantidade)}</td><td>${escapar(pdvMoeda(item.preco * item.quantidade))}</td></tr>`).join("");
    const total = Number(venda.valor_total);
    janela.document.open();
    janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comprovante #${escapar(venda.id_venda)}</title><style>
        body{font:14px Arial,sans-serif;max-width:360px;margin:24px auto;color:#222}h2{text-align:center;margin-bottom:4px}
        p{text-align:center}table{width:100%;border-collapse:collapse;margin:20px 0}th,td{padding:7px 3px;border-bottom:1px dashed #bbb;text-align:left}
        td:last-child,th:last-child{text-align:right}.total{font-size:20px;font-weight:bold;display:flex;justify-content:space-between}
        .linha{display:flex;justify-content:space-between;margin:8px 0}.nota{font-size:11px;color:#666}
        @media print{button{display:none}body{margin:0 auto}}
        </style></head><body><h2>DynaPrice</h2><p>Comprovante não fiscal<br>Venda #${escapar(venda.id_venda)}<br>${escapar(new Date().toLocaleString("pt-BR"))}</p>
        <table><thead><tr><th>Produto</th><th>Qtd.</th><th>Subtotal</th></tr></thead><tbody>${linhas}</tbody></table>
        <div class="total"><span>Total</span><span>${escapar(pdvMoeda(total))}</span></div>
        <div class="linha"><span>Pagamento</span><strong>${escapar(nomes[pagamento.forma] || pagamento.forma)}</strong></div>
        ${pagamento.forma === "dinheiro" ? `<div class="linha"><span>Recebido</span><strong>${escapar(pdvMoeda(pagamento.recebido))}</strong></div><div class="linha"><span>Troco</span><strong>${escapar(pdvMoeda(pagamento.troco))}</strong></div>` : ""}
        <p class="nota">Forma de pagamento registrada somente neste comprovante; integração com banco de dados pendente.</p>
        <button onclick="window.print()">Imprimir comprovante</button></body></html>`);
    janela.document.close();
}

// Segunda via reconstruída a partir dos dados persistidos no banco.
// A forma de pagamento não é exibida porque não é armazenada atualmente.
function pdvImprimirSegundaVia(venda, janela) {
    const escapar = (valor) => String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[caractere]);
    const itens = Array.isArray(venda.itens) ? venda.itens : [];
    const linhas = itens.map((item) => {
        const quantidade = Number(item.quantidade) || 0;
        const unitario = Number(item.preco_unitario) || 0;
        const subtotal = item.subtotal != null ? Number(item.subtotal) : quantidade * unitario;
        return `<tr><td>${escapar(item.nome || "Produto")}</td><td>${escapar(quantidade)}</td><td>${escapar(pdvMoeda(unitario))}</td><td>${escapar(pdvMoeda(subtotal))}</td></tr>`;
    }).join("");
    const cancelada = String(venda.status || "ATIVA").toUpperCase() !== "ATIVA";
    const dataOriginal = venda.data_hora || "Não informada";
    janela.document.open();
    janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <title>2ª via - Venda #${escapar(venda.id_venda)}</title><style>
        body{font:14px Arial,sans-serif;max-width:380px;margin:24px auto;color:#222}
        h2,p{text-align:center}h2{margin-bottom:4px}table{width:100%;border-collapse:collapse;margin:20px 0}
        th,td{padding:7px 3px;border-bottom:1px dashed #bbb;text-align:left}
        th:not(:first-child),td:not(:first-child){text-align:right}
        .total{font-size:20px;font-weight:bold;display:flex;justify-content:space-between}
        .nota{font-size:11px;color:#666}.cancelada{font-weight:bold;color:#b42318}
        @media print{button{display:none}body{margin:0 auto}}
        </style></head><body><h2>DynaPrice</h2>
        <p><strong>2ª VIA — COMPROVANTE NÃO FISCAL</strong><br>
        Venda #${escapar(venda.id_venda)}<br>Data da venda: ${escapar(dataOriginal)}</p>
        ${cancelada ? '<p class="cancelada">VENDA CANCELADA — SEM VALIDADE COMO COMPROVANTE DE PAGAMENTO</p>' : ''}
        <table><thead><tr><th>Produto</th><th>Qtd.</th><th>Unit.</th><th>Subtotal</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="4">Sem itens disponíveis</td></tr>'}</tbody></table>
        <div class="total"><span>Total</span><span>${escapar(pdvMoeda(Number(venda.valor_total) || 0))}</span></div>
        <p class="nota">Segunda via emitida a partir do histórico da venda.<br>
        Forma de pagamento não disponível no histórico.</p>
        <button type="button" onclick="window.print()">Imprimir segunda via</button>
        </body></html>`);
    janela.document.close();
}

// Modal reutilizável para avisos e confirmações, sem alert() ou confirm().
let dpDialogoOcupado = false;

function dpAbrirDialogo({ titulo, mensagem, tipo = "info", confirmar = false,
                          textoConfirmar = "Entendi", textoCancelar = "Voltar" }) {
    return new Promise((resolver) => {
        const overlay = document.getElementById("dynaprice-dialogo");
        const janela = overlay?.querySelector(".dp-dialogo");
        const botaoSim = document.getElementById("dp-dialogo-confirmar");
        const botaoNao = document.getElementById("dp-dialogo-cancelar");
        const icone = document.getElementById("dp-dialogo-icone");
        if (!overlay || !janela || !botaoSim || !botaoNao || !icone || dpDialogoOcupado) {
            console.error("Diálogo indisponível ou já aberto:", titulo, mensagem);
            resolver(false);
            return;
        }
        dpDialogoOcupado = true;
        const tipos = ["sucesso", "perigo", "erro", "info"];
        const estilo = tipos.includes(tipo) ? tipo : "info";
        janela.className = `dp-dialogo dp-dialogo--${estilo}`;
        atualizarTexto("dp-dialogo-titulo", titulo);
        atualizarTexto("dp-dialogo-descricao", mensagem);
        icone.textContent = estilo === "sucesso" ? "✓" : estilo === "perigo" ? "!" : estilo === "erro" ? "×" : "i";
        botaoSim.textContent = textoConfirmar;
        botaoNao.textContent = textoCancelar;
        botaoNao.hidden = !confirmar;
        const focoAnterior = document.activeElement;
        overlay.hidden = false;
        (confirmar ? botaoNao : botaoSim).focus();
        let finalizado = false;
        function concluir(valor) {
            if (finalizado) return;
            finalizado = true;
            overlay.hidden = true;
            botaoSim.removeEventListener("click", aceitar);
            botaoNao.removeEventListener("click", recusar);
            overlay.removeEventListener("click", clicarFora);
            document.removeEventListener("keydown", tecla);
            dpDialogoOcupado = false;
            if (focoAnterior?.isConnected && typeof focoAnterior.focus === "function") focoAnterior.focus();
            resolver(valor);
        }
        function aceitar() { concluir(true); }
        function recusar() { concluir(false); }
        function clicarFora(evento) { if (evento.target === overlay && confirmar) recusar(); }
        function tecla(evento) {
            if (evento.key === "Escape") {
                evento.preventDefault();
                if (confirmar) recusar(); else aceitar();
            }
            if (evento.key === "Tab") {
                const botoes = confirmar ? [botaoNao, botaoSim] : [botaoSim];
                const indice = botoes.indexOf(document.activeElement);
                if (evento.shiftKey && indice <= 0) {
                    evento.preventDefault(); botoes[botoes.length - 1].focus();
                } else if (!evento.shiftKey && indice === botoes.length - 1) {
                    evento.preventDefault(); botoes[0].focus();
                }
            }
        }
        botaoSim.addEventListener("click", aceitar);
        botaoNao.addEventListener("click", recusar);
        overlay.addEventListener("click", clicarFora);
        document.addEventListener("keydown", tecla);
    });
}

function dpAviso(opcoes) {
    return dpAbrirDialogo({ ...opcoes, confirmar: false });
}

function dpConfirmar(opcoes) {
    return dpAbrirDialogo({ ...opcoes, confirmar: true });
}

// Avaliação consultiva de promoções.
function configurarPromocaoIA(produtos) {
    const form = document.getElementById("promo-form");
    if (!form) return;
    const produto = document.getElementById("promo-produto");
    const botao = document.getElementById("promo-avaliar");
    const anterior = produto.value;
    produto.replaceChildren(new Option("Selecione um produto", ""));
    produtos.forEach(p => produto.add(new Option(`${p.nome} — ${formatarPreco(p.preco_atual)}`, String(p.id_produto))));
    if (produtos.some(p => String(p.id_produto) === anterior)) produto.value = anterior;
    botao.disabled = !produtos.length || form.dataset.ocupado === "1";
    if (form.dataset.configurado) return;
    form.dataset.configurado = "1";
    form.addEventListener("input", () => {
        atualizarTexto("promo-desconto-valor", `${document.getElementById("promo-desconto").value}%`);
        atualizarTexto("promo-dias-valor", `${document.getElementById("promo-dias").value} dias`);
        document.getElementById("promo-resultado").hidden = true;
        atualizarTexto("promo-mensagem", "");
    });
    form.addEventListener("submit", avaliarPromocaoIA);
}

async function avaliarPromocaoIA(evento) {
    evento.preventDefault();
    const form = evento.currentTarget;
    if (form.dataset.ocupado === "1") return;
    const id = Number(document.getElementById("promo-produto").value);
    if (!Number.isInteger(id) || id <= 0) return;
    const dados = {
        desconto_percentual: Number(document.getElementById("promo-desconto").value),
        dias: Number(document.getElementById("promo-dias").value),
        modo_administrador: document.getElementById("promo-modo").value === "admin"
    };
    const resultado = document.getElementById("promo-resultado");
    resultado.hidden = true;
    form.dataset.ocupado = "1";
    const controles = [...form.querySelectorAll("input, select, button")];
    controles.forEach(c => c.disabled = true);
    atualizarTexto("promo-mensagem", "Avaliando promoção...");
    try {
        const r = await enviarDados(`/api/ia/produtos/${id}/promocao`, "POST", dados);
        atualizarTexto("promo-veredito", r.veredito || "Sem parecer");
        document.getElementById("promo-veredito").dataset.veredito = r.veredito || "";
        atualizarTexto("promo-contexto", `${r.nome} · ${r.desconto_percentual}% de desconto · ${r.dias} dias`);
        const aviso = document.getElementById("promo-aviso");
        aviso.textContent = r.aviso || "";
        aviso.hidden = !r.aviso;
        const cobertura = r.cobertura_estoque_dias;
        const campos = [
            ["Preço atual", r.preco_atual, formatarPreco],
            ["Preço promocional", r.preco_promocional, formatarPreco],
            ["Demanda sem promoção", r.demanda_sem_promocao, v => `${v} un.`],
            ["Demanda com promoção", r.demanda_com_promocao, v => `${v} un.`],
            ["Faturamento sem promoção", r.receita_sem, formatarPreco],
            ["Faturamento com promoção", r.receita_com, formatarPreco],
            ["Variação de faturamento", r.variacao_receita_percentual, v => `${v}%`],
            ["Cobertura do estoque", cobertura, v => `${v} dias`],
            ["Risco de falta de estoque", cobertura, v => v < r.dias ? "Estoque pode acabar antes do fim" : "Cobertura suficiente estimada"],
            ["Elasticidade estimada", r.elasticidade_estimada, v => String(v)]
        ];
        const painel = document.getElementById("promo-indicadores");
        painel.replaceChildren();
        campos.forEach(([rotulo, valor, formatar]) => {
            const item = criarElemento("div");
            item.append(criarElemento("small", "", rotulo), criarElemento("strong", "", valor == null ? "Dados insuficientes" : formatar(valor)));
            painel.appendChild(item);
        });
        atualizarTexto("promo-motivo", r.motivo || "Sem justificativa.");
        atualizarTexto("promo-mensagem", "Avaliação concluída.");
        resultado.hidden = false;
    } catch (erro) {
        atualizarTexto("promo-mensagem", `Erro: ${erro.message}`);
    } finally {
        delete form.dataset.ocupado;
        controles.forEach(c => c.disabled = false);
    }
}

// Painel de etiquetas eletrônicas
let etiquetasOcupado = false;
function mensagemEtiquetas(texto, erro = false) {
    for (const id of ["etiquetas-mensagem", "fila-mensagem"]) {
        const el = document.getElementById(id);
        el.textContent = texto;
        el.classList.toggle("etiquetas-erro", erro);
    }
}
function erroEtiquetas(erro) {
    if (erro instanceof TypeError) return "Não foi possível conectar ao Flask. Confira se o servidor está rodando.";
    return erro.message || "Falha inesperada. Tente novamente.";
}
function bloquearEtiquetas(bloquear) {
    etiquetasOcupado = bloquear;
    document.querySelectorAll("#etiquetas-view button, #etiquetas-form input, #etiquetas-form select, #lcd-produto").forEach(el => {
        el.disabled = bloquear || el.dataset.bloqueado === "true";
    });
}
function mostrarUltimoLCD(dados) {
    const envio = dados?.ultimo_envio;
    atualizarTexto("lcd-ultimo", envio ? `Último envio confirmado: ${envio.nome} · ${envio.preco} · ${envio.data_hora}` : "Nenhum envio confirmado nesta sessão, ou estado desconhecido.");
}
function configurarEtiquetas() {
    let consultaLCD = false;
    setInterval(async () => {
        if (consultaLCD || etiquetasOcupado) return;
        consultaLCD = true;
        try {
            const estado = await buscarDados("/api/etiquetas/lcd");
            if (etiquetasOcupado) return;
            mostrarUltimoLCD(estado);
            const status = document.getElementById("lcd-monitoramento");
            status.textContent = estado.erro_monitoramento || (estado.produto_monitorado ? "Monitoramento automático ativo." : "Monitoramento inativo. Selecione e envie um produto.");
            status.classList.toggle("etiquetas-erro", Boolean(estado.erro_monitoramento));
        } catch (erro) {
            if (etiquetasOcupado) return;
            const status = document.getElementById("lcd-monitoramento");
            status.textContent = "Não foi possível consultar o monitoramento. Confira o Flask.";
            status.classList.add("etiquetas-erro");
        } finally { consultaLCD = false; }
    }, 3000);
    document.getElementById("lcd-form").addEventListener("submit", async evento => {
        evento.preventDefault();
        if (etiquetasOcupado) return;
        const codigo = document.getElementById("lcd-produto").value;
        const msg = document.getElementById("lcd-mensagem");
        bloquearEtiquetas(true);
        msg.classList.remove("etiquetas-erro");
        msg.textContent = "Enviando ao ESP32...";
        try {
            const resposta = await enviarDados("/api/etiquetas/lcd", "POST", {codigo_barras: codigo});
            if (resposta.confirmacao_dispositivo !== true) throw new Error("Envio não confirmado.");
            mostrarUltimoLCD(resposta);
            msg.textContent = "ESP32 confirmou o envio.";
        } catch (erro) {
            msg.textContent = erroEtiquetas(erro);
            msg.classList.add("etiquetas-erro");
            try { mostrarUltimoLCD(await buscarDados("/api/etiquetas/lcd")); } catch { mostrarUltimoLCD(null); }
        } finally { bloquearEtiquetas(false); }
    });
    document.getElementById("etiquetas-limpar-fila").addEventListener("click", () => cancelarFilaEtiqueta());
    document.getElementById("etiquetas-recarregar").addEventListener("click", () => carregarEtiquetas());
    document.getElementById("etiquetas-form").addEventListener("submit", async evento => {
        evento.preventDefault();
        if (etiquetasOcupado) return;
        const form = evento.currentTarget;
        const dados = Object.fromEntries(new FormData(form));
        bloquearEtiquetas(true);
        try {
            mensagemEtiquetas("Cadastrando etiqueta...");
            await enviarDados("/api/etiquetas", "POST", dados);
            form.reset();
            mensagemEtiquetas("Etiqueta cadastrada. Envie a atualização inicial pela fila.");
            await atualizarPainelEtiquetas();
        } catch (erro) { mensagemEtiquetas(erroEtiquetas(erro), true); }
        finally { bloquearEtiquetas(false); }
    });
}
async function cancelarFilaEtiqueta(id = null) {
    if (etiquetasOcupado) return;
    const confirmou = await dpAbrirDialogo({titulo: id === null ? "Limpar fila" : "Remover atualização", mensagem: id === null ? "Cancelar todas as atualizações pendentes?" : "Cancelar esta atualização pendente?", tipo: "perigo", confirmar: true, textoConfirmar: "Confirmar"});
    if (!confirmou || etiquetasOcupado) return;
    bloquearEtiquetas(true);
    try {
        mensagemEtiquetas("Cancelando atualizações...");
        const url = id === null ? "/api/etiquetas/pendentes/cancelar" : `/api/etiquetas/atualizacoes/${id}/cancelar`;
        const resposta = await enviarDados(url, "POST", {});
        if (!Number.isInteger(resposta.quantidade_canceladas)) throw new Error("Resposta de cancelamento inválida. Atualize a lista.");
        mensagemEtiquetas(`${resposta.quantidade_canceladas} atualização(ões) cancelada(s).`);
        try { await atualizarPainelEtiquetas(); } catch (erro) { mensagemEtiquetas("Cancelamento registrado. Recarregue a lista.", true); }
    } catch (erro) { mensagemEtiquetas(erroEtiquetas(erro), true); }
    finally { bloquearEtiquetas(false); }
}
async function carregarEtiquetas() {
    if (etiquetasOcupado) return;
    bloquearEtiquetas(true);
    mensagemEtiquetas("Carregando etiquetas...");
    try { await atualizarPainelEtiquetas(); mensagemEtiquetas(""); }
    catch (erro) { mensagemEtiquetas(erroEtiquetas(erro), true); }
    finally { bloquearEtiquetas(false); }
}
async function atualizarPainelEtiquetas() {
    const [cadastro, fila, produtos, lcd] = await Promise.all([
        buscarDados("/api/etiquetas"), buscarDados("/api/etiquetas/pendentes"), buscarDados("/api/produtos"), buscarDados("/api/etiquetas/lcd")
    ]);
    mostrarUltimoLCD(lcd);
    const lcdSelect = document.getElementById("lcd-produto");
    const lcdAnterior = lcdSelect.value;
    lcdSelect.replaceChildren(new Option("Selecione um produto", ""));
    for (const produto of obterLista(produtos)) lcdSelect.add(new Option(`${produto.nome} · ${formatarPreco(produto.preco_atual)}`, produto.codigo_barras));
    if ([...lcdSelect.options].some(o => o.value === lcdAnterior)) lcdSelect.value = lcdAnterior;
    const etiquetas = obterLista(cadastro, "etiquetas");
    const pendentes = obterLista(fila, "atualizacoes").sort((a,b) => a.id_atualizacao - b.id_atualizacao);
    atualizarTexto("etiquetas-total", etiquetas.length);
    atualizarTexto("etiquetas-total-fila", pendentes.length);
    atualizarTexto("etiquetas-total-confirmadas", etiquetas.filter(e => e.status === "atualizada_confirmada").length);
    atualizarTexto("etiquetas-pendentes", pendentes.length);
    const select = document.getElementById("etiquetas-produto");
    const anterior = select.value;
    select.replaceChildren(new Option("Selecione um produto", ""));
    const vinculados = new Set(etiquetas.map(e => String(e.codigo_barras)));
    for (const produto of obterLista(produtos)) {
        if (!vinculados.has(String(produto.codigo_barras))) select.add(new Option(`${produto.nome} · ${produto.codigo_barras}`, produto.codigo_barras));
    }
    if ([...select.options].some(o => o.value === anterior)) select.value = anterior;
    const lista = document.getElementById("etiquetas-cadastradas");
    lista.replaceChildren();
    if (!etiquetas.length) lista.textContent = "Nenhuma etiqueta cadastrada.";
    for (const e of etiquetas) {
        const linha = criarElemento("div", "etiquetas-registro");
        const info = criarElemento("div");
        info.append(criarElemento("strong", "", `${e.identificador} · ${e.nome_produto}`), criarElemento("div", "data-details", `${e.dispositivo} · ${e.tipo_display} · ${e.comunicacao_display}`));
        const confirmado = e.status === "atualizada_confirmada";
        const dados = criarElemento("div");
        dados.append(criarElemento("span", `etiquetas-status ${confirmado ? "etiquetas-ok" : ""}`, confirmado ? "Envio anterior confirmado" : String(e.status || "Não confirmado").replaceAll("_", " ")), criarElemento("div", "data-details", e.ultima_atualizacao ? `Preço registrado: ${formatarPreco(e.preco_exibido)} · ${e.ultima_atualizacao}` : "Aguardando primeiro envio"));
        linha.append(info, dados); lista.append(linha);
    }
    const destino = document.getElementById("etiquetas-lista");
    destino.replaceChildren();
    if (!pendentes.length) destino.textContent = "Nenhuma atualização pendente.";
    const limpar = document.getElementById("etiquetas-limpar-fila");
    limpar.dataset.bloqueado = String(!pendentes.length);
    limpar.disabled = etiquetasOcupado || !pendentes.length;
    const vistos = new Set();
    for (const item of pendentes) {
        const linha = criarElemento("div", "etiquetas-registro");
        const info = criarElemento("div");
        info.append(criarElemento("strong", "", `${item.identificador} · ${item.nome_produto}`), criarElemento("div", "data-details", `Novo preço: ${formatarPreco(item.novo_preco)} · Origem: ${item.origem} · ${item.data_hora}`));
        const botao = criarElemento("button", "btn-primary", "Enviar ao ESP32");
        botao.type = "button";
        botao.dataset.bloqueado = String(vistos.has(item.id_etiqueta));
        vistos.add(item.id_etiqueta);
        if (botao.dataset.bloqueado === "true") botao.textContent = "Aguardando anterior";
        botao.disabled = etiquetasOcupado || botao.dataset.bloqueado === "true";
        botao.addEventListener("click", async () => {
            if (etiquetasOcupado) return;
            bloquearEtiquetas(true);
            mensagemEtiquetas("Enviando preço e aguardando confirmação do ESP32...");
            try {
                const resposta = await enviarDados(`/api/etiquetas/atualizacoes/${item.id_atualizacao}/processar`, "POST", {});
                if (resposta.confirmacao_dispositivo !== true) throw new Error("O servidor não confirmou o envio ao dispositivo.");
                mensagemEtiquetas(`ESP32 confirmou o envio de ${formatarPreco(item.novo_preco)}.`);
                try { await atualizarPainelEtiquetas(); } catch (erro) { mensagemEtiquetas("Envio confirmado, mas a lista não foi atualizada. Recarregue a lista.", true); botao.dataset.bloqueado = "true"; }
            } catch (erro) { mensagemEtiquetas(erroEtiquetas(erro), true); }
            finally { bloquearEtiquetas(false); }
        });
        const remover = criarElemento("button", "btn-secondary", "Remover da fila");
        remover.type = "button";
        remover.disabled = etiquetasOcupado;
        remover.addEventListener("click", () => cancelarFilaEtiqueta(item.id_atualizacao));
        const acoes = criarElemento("div");
        acoes.append(botao, remover);
        linha.append(info, acoes); destino.append(linha);
    }
}
