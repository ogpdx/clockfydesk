# Clockfy Desk

App leve (PWA) para usar o Clockfy da empresa direto da área de trabalho.

## Rodar local (só Node.js, sem npm install)
1. Dois cliques em `iniciar.bat` (ou `node serve.js` e abra http://localhost:5173).
2. No Edge/Chrome: menu ⋮ → **Instalar Clockfy Desk** (só na primeira vez).
3. Para abrir com o Windows: `Win+R` → `shell:startup` → cole um atalho do `iniciar.bat`.

## Netlify (alternativa, igual ao LifeOS)
Faça o deploy da pasta; o `netlify.toml` cria o proxy `/api/*` → API do Clockfy.

## Login
Gere a chave em **Clockfy → Chaves de API** e cole no app. URL base padrão: `/api`.
A chave fica salva só no `localStorage` do navegador.
