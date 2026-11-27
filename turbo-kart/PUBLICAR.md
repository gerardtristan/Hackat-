# Cómo publicar Turbo Kart en internet (paso a paso)

Lo que vamos a hacer es subir el código a GitHub y conectarlo con Render, un servicio gratuito que lo ejecuta y le da una URL pública.

## 0. Requisitos
- Una cuenta de GitHub (https://github.com).
- Una cuenta de Render (https://render.com). Lo más cómodo es crearla con el botón "Sign in with GitHub".

## 1. Subir el código a GitHub
1. Descomprime el zip. Tendrás una carpeta `turbo-kart`.
2. En GitHub, pulsa **New repository**. Ponle de nombre `turbo-kart`, márcalo como **Public** y pulsa **Create repository**.
3. En la página del repositorio vacío, pulsa **"uploading an existing file"**.
4. Arrastra **todo el contenido** de la carpeta `turbo-kart`: `server.js`, `package.json`, `package-lock.json`, la carpeta `public`, `README.md`, etc. Sube lo que hay dentro, no la carpeta en sí.
5. Pulsa **Commit changes**.

> No hace falta subir `node_modules`: Render la instala solo.

## 2. Publicarlo en Render
1. En https://dashboard.render.com pulsa **New → Web Service**.
2. Elige el repositorio `turbo-kart`. Si no aparece, pulsa "Configure account" y dale permiso.
3. Rellena:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Pulsa **Deploy Web Service** y espera 2 o 3 minutos, hasta que ponga **Live**.
5. Arriba verás la URL pública, del tipo `https://turbo-kart-xxxx.onrender.com`. Esa es la que se entrega.

## 3. Probar que es multijugador de verdad
1. Abre la URL en el ordenador, escribe un nombre y pulsa **Crear sala**.
2. Pulsa **Compartir enlace** y ábrelo en el móvil (con datos móviles, para comprobar que funciona fuera del wifi de clase).
3. Cuando salgan los dos jugadores, pulsa **¡Empezar carrera!**

## Avisos importantes
- **El plan gratuito de Render "se duerme"** si nadie entra en 15 minutos. La primera carga después tarda unos 50 segundos. **Abre la URL 5 minutos antes de presentar.**
- Si cambiáis algo del código, basta con subir los archivos nuevos a GitHub: Render vuelve a publicar solo.
- Máximo 10 jugadores por sala. Los bots solo están en el modo práctica.
