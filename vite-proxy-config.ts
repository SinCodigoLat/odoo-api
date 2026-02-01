/**
 * Configuración de Vite para proxy de Odoo
 *
 * Este proxy evita errores de CORS al llamar a Odoo desde desarrollo local.
 * Agregar esto a vite.config.ts
 */

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Proxy para Odoo - redirige /api/odoo/* a la URL real de Odoo
      '/api/odoo': {
        target: process.env.VITE_ODOO_URL || 'https://tu-instancia.odoo.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/odoo/, ''),
        secure: true,
        // Headers adicionales si es necesario
        headers: {
          'Origin': process.env.VITE_ODOO_URL || 'https://tu-instancia.odoo.com',
        },
      },
    },
  },
});

/**
 * Variables de entorno necesarias (.env.local):
 *
 * VITE_ODOO_URL=https://tu-instancia.odoo.com
 * VITE_ODOO_DATABASE=nombre_base_datos
 * VITE_ODOO_USERNAME=usuario@email.com
 * VITE_ODOO_PASSWORD=tu_contraseña
 */
