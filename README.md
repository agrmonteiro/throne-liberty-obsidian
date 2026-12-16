# Tier2 Command Lab

**Análise de builds, otimização de personagem e medidor de combate para Throne & Liberty — por AgrMonteiro**

Ferramenta desktop para Windows, feita por jogador para jogador: importe seu personagem, descubra onde sua build perde dano, simule trocas de equipamento antes de gastar, e analise seu desempenho real em combate — tudo num app só, em PT-BR ou EN, sem depender de planilha.

> Projeto de fã, independente. Sem afiliação com a NCSoft ou a Amazon Games.

## Dois modos, um app

- **Modo Jogador** — menu simples com 5 abas: Início (Meu Guia), Meu Personagem, Melhorar Build, Skills & Rotação e Overlay & Combate
- **Modo Avançado** — todas as ferramentas de theorycraft liberadas, agrupadas em Builds, Combate e Treinamento

## Personagem e builds

- **Meu Personagem** — ficha completa em camadas: base, maestria, artefato, runas e perfis de combate, com editor de equipamentos, traits e skill cores
- **Importação via Questlog** — cole o link da build e o app extrai os stats, com preview editável, marcação visual dos campos editados à mão e atualização com diff do que mudou
- **Importação por OCR** — leitura de ficha, maestria e artefato a partir de imagem/tela
- **Melhorar Build (BiS Optimizer)** — otimizador de arsenal que avalia seu inventário e monta a melhor combinação por slot, com pesos de prioridade, presets, recomendação de maestria e plano completo de build
- **Build Coach e simulador de upgrade** — conselhos de melhoria e simulação de troca/evolução de peças antes de investir
- **Comparador** — duas builds lado a lado, com gráfico de diferença e modo simulador
- **Calculadora de dano** — engine própria de DPS com os bônus do T&L
- **Sensibilidade** — quanto DPS cada ponto de stat (Crit, CDR etc.) realmente entrega
- **Catálogos completos** — equipamentos, traits, sets, fontes de drop, skill cores, runas, consumíveis, ressonância de traits, skills em PT-BR/EN e árvores de maestria

## Combate ao vivo e análise

- **Overlay / Medidor de dano** — DPS ao vivo com abas de origens, histórico, buffs e causa mortis, cronômetro, exportação e assistente de configuração
- **Entidades** — lista ao vivo de jogadores e monstros/chefes detectados, com busca, filtros e stats
- **Leitor de log de combate** — DPS ao longo do tempo, detalhamento por skill, taxa de crit/heavy, detecção automática de pulls e visão dividida para comparar dois logs lado a lado
- **Ranking de pulls** — ordene e avalie seus pulls para decidir onde investir
- **Laboratório de combate** — simulação e otimização de prioridade de skills, comparação do plano com o pull real e medição de runs de 2 minutos

## E ainda

- **Dados do jogo sempre atuais** — sincronização de dados (hot data) sem precisar reinstalar o app
- **Atualização automática** — o app avisa e se atualiza via GitHub Releases
- **Integração com IA (MCP)** — servidor MCP embutido para conectar assistentes de IA aos dados do app
- **Feedback dentro do app** — reporte bug ou sugira ideia direto para o Discord
- **10 temas visuais**, escala automática de interface e interface **PT-BR / EN**

## Download

Baixe o instalador mais recente na página de [Releases](https://github.com/agrmonteiro/tier2-command-lab-releases/releases) e instale no Windows 10 ou superior. O instalador já inclui os componentes necessários — não precisa instalar Python nem nada separado. Depois disso, o app se mantém atualizado automaticamente.

## Dados e privacidade

Suas builds e logs de combate ficam salvos localmente no seu PC. O app só acessa a rede para o que você pedir ou para se manter atual: importação do Questlog, checagem de atualização, sincronização dos dados do jogo e o feedback que você enviar pelo botão do app.

## Em desenvolvimento

- Rotação de skills (timeline interativa, DoTs, buffs e conflitos de cooldown)
- Macro

## Stack

Electron · React 18 · TypeScript · Vite · Tailwind CSS · Zustand · Recharts

## Autor

Feito por **AgrMonteiro** — jogador de Throne & Liberty e especialista em BI. Feedback, ideias e bugs são bem-vindos pelo botão de feedback dentro do app.

---

*Tier2 Command Lab é um projeto independente de fã. Throne & Liberty é marca de seus respectivos donos.*
