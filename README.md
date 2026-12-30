# ⚡ Monitor Enel RJ — Painel de Energia em Tempo Real

Painel interativo e **PWA (Progressive Web App)** para monitoramento em tempo real de faltas de energia na área de concessão da **Enel Distribuição Rio (66 municípios + 1.013 bairros)**, com dados oficiais atualizados a cada **5 minutos**, histórico persistente e diário pessoal de quedas.

## Funcionalidades
- **Dados oficiais ao vivo da Enel RJ** (atualizados a cada 5 min): equipes em atividade, clientes ativos, total de ocorrências (emergenciais vs. programadas), clientes interrompidos e faixas de duração (`<1h`, `1-3h`, `3-6h`, `6-12h`, `12-24h`, `24-48h`, `>48h`).
- **Mapa Interativo (Leaflet + GeoJSON oficial)**: visualização por município e clique para detalhar os **bairros** com polígonos reais e botão de GPS.
- **Meus Locais Monitorados (Favoritos)** + **Alertas no navegador** quando houver queda ou restabelecimento na sua cidade/bairro.
- **Histórico & Gráficos Persistentes**: 6h, 24h, 48h, 7d e 30d em banco **SQLite** (modo local) e **branch `data`** (modo nuvem GitHub Pages).
- **Meu Diário de Quedas**: cronômetro com 1 toque ("Faltou luz agora!" / "A luz voltou!"), vinculação automática ao número da ocorrência da Enel RJ, canais de emergência 1-toque (WhatsApp Elena, 0800, ANEEL 167) e exportação CSV para ressarcimento/reclamação.
- **PC + Android (PWA)**: instalável na tela inicial do Android e funciona mesmo no 4G/5G quando faltar luz em casa.

## Como usar

### 1. Na Nuvem (PC e Android — funciona no 4G/5G mesmo sem luz em casa)
Acesse: **https://ryanmarinho.github.io/enel-rj-monitor/**
- No Android (Chrome): toque no menu **⋮ → Adicionar à tela inicial / Instalar app**.

### 2. Servidor Local com Banco SQLite (PC + Android no Wi-Fi)
Dê duplo clique em **`iniciar-servidor.bat`** ou execute:
```bash
npm start
```
- PC: `http://localhost:3847`
- Android (mesma rede Wi-Fi): use o IP exibido no terminal (ex.: `http://10.x.x.x:3847`).
- Banco persistente salvo em `data/enel-monitor.db`.
