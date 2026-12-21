# ADR 0004 — Offline, fila de envio e relatórios

**Situação:** aceita (21/12/2026)

- **Escrita sempre local primeiro.** Registros e fotos vão para o IndexedDB (Dexie) e sobem por uma fila.
  Cada envio leva um `op_id` gravado antes da chamada; o servidor guarda o resultado em `sync_operacoes`
  e devolve o mesmo resultado em caso de reenvio (queda de rede não duplica).
- **Revisão otimista.** O aparelho envia a revisão que editou; se outra pessoa alterou antes, o servidor
  responde `conflito` e o usuário escolhe manter a sua versão ou usar a do servidor.
- **Fotos em bytes**, nunca Blob (iPhone), comprimidas para 1600 px / ~300 KB, validadas pela assinatura.
  Só sobem depois que o registro existe no servidor; o caminho no Storage é conferido pelo banco.
- **Leitura:** rede primeiro, cache local depois. TanStack Query em `networkMode: 'always'` para que as telas
  funcionem sem internet (o padrão da biblioteca pausava as consultas offline).
- **Aprovar, consolidar, fechar e relatórios exigem internet** (regra da especificação: decisões no servidor).
- **PDF no aparelho (jsPDF), carregado sob demanda.** Mantém o pacote principal em ~220 KB gzip; como o PDF já
  depende de internet para baixar as fotos, o carregamento sob demanda não prejudica o modo offline.
  Desvio do planejamento: o PDF roda na thread principal, não em Web Worker; medir em aparelho simples na
  homologação e mover para Worker se travar.
