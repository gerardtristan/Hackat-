# Decisions

Decisions preses de forma autònoma durant el hackató (la més simple quan hi havia dubte).

- **Repo GitHub:** ja hi havia un remot `origin` = gerardtristan/Hackat- (GitHub converteix "Hackató" en "Hackat-"). `gh` no està instal·lat, així que fem servir aquest remot en lloc de crear-ne un de nou anomenat "Hackato".
- **PDF de l'enunciat:** no es puja al repo (`*.pdf` a .gitignore); és material del curs i pesa 1,2 MB.
- **Express 5:** npm instal·la la versió 5; les rutes simples que fem servir funcionen igual.
- **Subagents:** els agents personalitzats de .claude/agents/ no estan carregats en aquesta sessió; fem servir subagents generals amb les instruccions de cada agent enganxades al principi.
- **alive al state:** el servidor envia 1/0; els clients accepten també true/false.
- **Pantalla que es reconnecta:** crea una sala nova (els mòbils han de tornar a entrar amb el codi nou). És el més simple.
- **Tràiler:** `<video preload="none">` perquè no demani trailer.mp4 fins que algú premi play (encara no hi ha vídeo).
- **favicon.ico:** el servidor respon 204 per evitar un 404 a la consola.
- **Reconnexió ràpida:** si un mòbil torna a entrar abans que el servidor detecti la desconnexió (~20 s), rep name_taken. Es revisa a l'onada 3 (robustesa).
