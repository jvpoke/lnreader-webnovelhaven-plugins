# LNReader — The Web Novel Haven

Repositório de plugins para LNReader contendo os plugins **The Web Novel Haven**, **Literotica** e **Reaper Novels**.

Os plugins leem novels publicadas em [The Web Novel Haven](https://thewebnovelhaven.wordpress.com/), [Literotica](https://www.literotica.com/) e [Reaper Novels](https://reapernovels.com/). Cada adaptador busca catálogo, pesquisa, capas, capítulos e conteúdo diretamente do site correspondente.

## Instalação no LNReader

Adicione este índice nas fontes de plugins:

```text
https://raw.githubusercontent.com/jvpoke/lnreader-webnovelhaven-plugins/main/.dist/plugins.min.json
```

## Estrutura

- `.dist/plugins.min.json`: índice compacto consumido pelo LNReader.
- `.dist/plugins.json`: índice legível para inspeção.
- `.js/src/plugins/english/thewebnovelhaven.js`: implementação do The Web Novel Haven.
- `.js/src/plugins/english/literotica.js`: implementação do Literotica.
- `.js/src/plugins/english/reapernovels.js`: implementação do Reaper Novels.
- `public/static/src/en/*/icon.png`: ícones dos plugins.

O repositório não copia capítulos ou novels. Ele contém apenas o código do adaptador que lê o site no momento do uso.

## Fonte

Sites: <https://thewebnovelhaven.wordpress.com/>, <https://www.literotica.com/> e <https://reapernovels.com/>

Formato de referência: índice de plugins LNReader v3.0.0.
