# Monitor Enel RJ — Painel de Energia em Tempo Real

Painel interativo e **PWA (Progressive Web App)** para monitoramento em tempo real de faltas de energia na área de concessão da **Enel Distribuição Rio (66 municípios + 1.013 bairros)**, com coleta automática **24/7 a cada 5 minutos na Cloudflare (Workers + D1)**, telemetria em tempo real do **ONS (Carga SE/CO, SIN Brasil e Usina Nuclear de Angra)**, alertas meteorológicos **INMET**, previsão climática **Open-Meteo 12h (Sensação Térmica + CAPE/Raios)**, radar de chuva **RainViewer**, inteligência histórica D1 e diário pessoal de quedas sincronizado entre PC e Android.

## Funcionalidades

- **Coleta 24/7 na Cloudflare Edge (`*/5 * * * *`) + Edge Cache + Fallback Resiliente (v6.5)**: dados oficiais da Enel RJ, balanço energético do **ONS**, alertas ativos do **INMET** e clima das 7 regiões do RJ persistidos no **Cloudflare D1** com buckets diários compactos (`muns_day_YYYY-MM-DD`, ~1,8% da cota gratuita de escritas e ~1,6% de leituras), deduplicação automática de boletins, cache de borda (`0 rows_read` em cache hit), ETag 304 e **fallback automático ao vivo em Edge Cache** caso o D1 fique temporariamente indisponível.
- **Inteligência Operacional & Pulso da Rede**: *Health Score* (`0–100`), anomalia em tempo real (*agora vs média histórica da mesma hora*), velocidade de restabelecimento + **ETA estimado de normalização**, comparativo boletim-a-boletim com tags **`🆕 NOVA`** / **`📈 +N`** e pipeline de equipes em campo.
- **ONS + Clima & Risco Elétrico 12h**: carga instantânea Sudeste/CO e SIN (MW), mix de geração (Hidráulica, Itaipu, Térmica, Nuclear Angra 1 & 2, Eólica/Solar), sensação térmica, índice **CAPE (risco de tempestade/raios)** e grade horária de risco das próximas 12h por macrorregião.
- **Inteligência Histórica D1 (`/api/analytics`)**: perfil de quedas por **hora do dia (00h–23h Brasília)** para o RJ ou cidade selecionada, **Ranking de Reincidência & Estabilidade (7 dias)** e **Linha do Tempo de Boletins Oficiais Enel**.
- **Mapa Interativo (Leaflet + GeoJSON simplificado) + Modo Economia 4G/5G (`Eco`)**: visualização coroplética por município e detalhamento por **bairro** (GeoJSONs otimizados em -50% a -56%), focos críticos, radar de chuva animado (RainViewer), GPS e **Modo Economia 4G** (desativa tiles PNG de mapa e pré-carregamentos para funcionar até em redes congestionadas durante apagões).
- **Meus Locais Monitorados (Favoritos) + Sparklines 24h reais**: marcação da residência (🏠 Minha Casa), alertas no navegador e compartilhamento rápido via WhatsApp — sincronizados entre PC e Android via Cloudflare D1.
- **Diário de Quedas & Direitos ANEEL (REN 1000/2021)**: cronômetro 1-toque, vínculo automático com o número da ocorrência Enel, cálculo de DIC/FIC/DMIC, texto pronto de reclamação ANEEL e exportação CSV.

## Estrutura do repositório

```text
enel-rj-monitor/
├── .github/
│   └── workflows/
│       ├── collect-enel.yml            # Coleta de backup agendada via GitHub Actions (branch data)
│       └── deploy-pages.yml            # Publicação automática do PWA no GitHub Pages
├── cloudflare-worker/
│   ├── worker.mjs                      # Worker 24/7: Cron 5 min, Enel/ONS/INMET/CAPE 12h, buckets diários D1 e fallback Edge Cache
│   └── wrangler.jsonc                  # Configuração do Worker, Cron Trigger, D1 e observabilidade
├── public/
│   ├── data/
│   │   ├── latest.json                 # Último snapshot consolidado (fallback estático)
│   │   ├── occurrences.json            # Lista de ocorrências detalhadas (fallback estático)
│   │   ├── history-24h.json            # Série histórica de 24h/48h (fallback estático)
│   │   └── history-daily.json          # Série histórica horária de 7d/30d (fallback estático)
│   ├── geo/
│   │   ├── municipios.geojson          # Polígonos simplificados dos 65 municípios Enel RJ
│   │   ├── bairros-index.json          # Índice geográfico de bairros por município IBGE
│   │   └── bairros/                    # 65 GeoJSONs sob demanda por código IBGE (<CD_MUN>.geojson)
│   ├── icons/
│   │   ├── icon.svg                    # Ícone vetorial base do aplicativo
│   │   ├── icon-192.png                # Ícone PWA Android (192x192)
│   │   └── icon-512.png                # Ícone PWA splash/atalho (512x512)
│   ├── index.html                      # Interface principal do painel (Mapa, Regiões, Ocorrências, Histórico, Diário)
│   ├── styles.css                      # Design system responsivo (Desktop + Mobile, temas Claro/Escuro)
│   ├── app.js                          # Lógica do painel, Leaflet, Chart.js, Cloudflare D1 sync e ANEEL
│   ├── sw.js                           # Service Worker PWA (cache offline de shell, GeoJSON e API)
│   └── manifest.webmanifest            # Manifesto de instalação PWA no Android e Desktop
├── scripts/
│   ├── enel-fetcher.mjs                # Coletor oficial Enel RJ + INMET + Open-Meteo (Node.js)
│   ├── collect.mjs                     # Gerador de snapshots e históricos JSON para o branch data
│   ├── sync-to-cloud.mjs               # Sincronizador local opcional para o branch data no GitHub
│   ├── build-geo.mjs                   # Download e simplificação dos polígonos GeoJSON oficiais
│   ├── generate-icons.mjs              # Geração dos ícones PNG a partir do SVG base
│   └── run-sync-hidden.vbs             # Launcher silencioso Windows para tarefa agendada opcional
├── server.mjs                          # Servidor local Node.js + SQLite nativo (porta 3847 / LAN Wi-Fi)
├── package.json                        # Metadados e scripts npm do projeto
├── iniciar-servidor.bat                # Atalho Windows para subir o servidor SQLite local
├── instalar-sync-5min.bat              # Atalho opcional para instalar sincronização local no Windows
├── remover-sync-5min.bat               # Atalho para remover a tarefa agendada local no Windows
├── publicar-github.bat                 # Atalho para publicar alterações no GitHub
└── README.md                           # Documentação do projeto e estrutura do repositório
```

*(Bancos SQLite locais em `data/*.db`, logs de execução, `node_modules/` e arquivos `.env` ficam fora do git via `.gitignore`; os dados em produção rodam no banco Cloudflare D1 `enel-rj-db`.)*

## Como usar

### 1. Na Nuvem 24/7 (PC e Android — funciona no 4G/5G)
- Acesse: **https://ryanmarinho.github.io/enel-rj-monitor/**
- Backend Edge ativo em: `https://enel-rj-monitor.ryanmarinho.workers.dev`
- No Android (Chrome): menu **⋮ → Instalar aplicativo / Adicionar à tela inicial**.

### 2. Servidor Local Opcional (SQLite na rede Wi-Fi)
Execute `iniciar-servidor.bat` ou:
```bash
npm start
```
- PC: `http://localhost:3847` | Android no Wi-Fi: IP exibido no terminal.
