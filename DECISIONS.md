# Decisions

Decisions preses de forma autònoma durant el hackató (la més simple quan hi havia dubte).

- **Repo GitHub:** ja hi havia un remot `origin` = gerardtristan/Hackat- (GitHub converteix "Hackató" en "Hackat-"). `gh` no està instal·lat, així que fem servir aquest remot en lloc de crear-ne un de nou anomenat "Hackato".
- **PDF de l'enunciat:** no es puja al repo (`*.pdf` a .gitignore); és material del curs i pesa 1,2 MB.
- **Express 5:** npm instal·la la versió 5; les rutes simples que fem servir funcionen igual.
- **Subagents:** els agents personalitzats de .claude/agents/ no estan carregats en aquesta sessió; fem servir subagents generals amb les instruccions de cada agent enganxades al principi.
- **alive al state:** el servidor envia 1/0; els clients accepten també true/false.
