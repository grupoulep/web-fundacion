import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ command }) => {
  const base = command === 'build' ? './' : '/';

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-production-security-headers',
        apply: 'build',
        transformIndexHtml(html: string) {
          let extraApiOrigin = '';
          const rawApiBase = process.env.VITE_API_BASE_URL?.trim() || '';
          if (rawApiBase) {
            try {
              const parsed = new URL(rawApiBase);
              if (parsed.protocol === 'https:') {
                extraApiOrigin = ` ${parsed.origin}`;
              }
            } catch {
              // Ignore invalid URL
            }
          }
          let extraSupabaseOrigins = '';
          const rawSupabaseUrl = process.env.VITE_SUPABASE_URL?.trim() || '';
          if (rawSupabaseUrl) {
            try {
              const parsed = new URL(rawSupabaseUrl);
              if (parsed.protocol === 'https:') {
                extraSupabaseOrigins = ` ${parsed.origin} wss://${parsed.host}`;
              }
            } catch {
              // Ignore invalid URL
            }
          }
          const chatFlowOrigin = 'https://chat-pagina-web.onrender.com';
          const csp = [
            "default-src 'self'",
            "script-src 'self' https://checkout.bold.co https://apis.google.com https://www.gstatic.com https://fluted-graph-72ts5.firebaseapp.com",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "img-src 'self' https: data:",
            "font-src 'self' https: data: https://fonts.gstatic.com",
            "media-src 'self'",
            `connect-src 'self'${extraApiOrigin}${extraSupabaseOrigins} https://web-fundacion-jyc4.onrender.com https://*.supabase.co wss://*.supabase.co ${chatFlowOrigin} https://checkout.bold.co https://*.bold.co https://formsubmit.co https://*.googleapis.com https://apis.google.com https://accounts.google.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com`,
            `frame-src 'self' ${chatFlowOrigin} https://checkout.bold.co https://*.bold.co https://fluted-graph-72ts5.firebaseapp.com https://accounts.google.com https://apis.google.com`,
            "form-action 'self' https://checkout.bold.co https://*.bold.co https://formsubmit.co",
            "base-uri 'self'",
            "object-src 'none'",
            'upgrade-insecure-requests',
          ].join('; ');
          const securityMeta = `    <meta http-equiv="Content-Security-Policy" content="${csp}" />`;
          return html.replace(
            '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
            `<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${securityMeta}`
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          politicaPrivacidad: path.resolve(__dirname, 'politica-privacidad.html'),
          terminosDeUso: path.resolve(__dirname, 'terminos-de-uso.html'),
          estudiantes: path.resolve(__dirname, 'estudiantes.html'),
          campus: path.resolve(__dirname, 'campus.html'),
          cursos: path.resolve(__dirname, 'cursos.html'),
          empresa: path.resolve(__dirname, 'empresa.html'),
          tramites: path.resolve(__dirname, 'tramites.html'),
          pqrs: path.resolve(__dirname, 'pqrs.html'),
          preguntasFrecuentes: path.resolve(__dirname, 'preguntas-frecuentes.html'),
          transparencia: path.resolve(__dirname, 'transparencia.html'),
          donaciones: path.resolve(__dirname, 'donaciones.html'),
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
