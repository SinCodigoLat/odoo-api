/**
 * Odoo Polling Sync - Detectar cambios de precios
 *
 * Para Odoo SaaS donde no hay webhooks disponibles.
 * Usa write_date para detectar productos modificados.
 *
 * Uso:
 *   node sync-polling.js           # Una vez
 *   node sync-polling.js --watch   # Continuo cada 5 min
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

// Configuración - usa variables de entorno o crea un .env
const config = {
  url: process.env.ODOO_URL || 'https://TU-EMPRESA.odoo.com',
  db: process.env.ODOO_DB || 'tu-empresa',
  username: process.env.ODOO_USERNAME || 'tu-email@ejemplo.com',
  password: process.env.ODOO_PASSWORD || 'tu-password',
  pollInterval: 5 * 60 * 1000, // 5 minutos
  stateFile: path.join(__dirname, '.sync-state.json')
};

let sessionCookie = null;

// ============================================
// UTILIDADES
// ============================================

function jsonRpc(endpoint, params) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({
      jsonrpc: '2.0',
      method: 'call',
      params: params,
      id: Date.now()
    });

    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    };
    if (sessionCookie) headers['Cookie'] = sessionCookie;

    const url = new URL(config.url);
    const options = {
      hostname: url.hostname,
      path: endpoint,
      method: 'POST',
      headers
    };

    const req = https.request(options, (res) => {
      let body = '';
      const setCookie = res.headers['set-cookie'];
      if (setCookie) {
        const sid = setCookie.find(c => c.startsWith('session_id='));
        if (sid) sessionCookie = sid.split(';')[0];
      }
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('Invalid JSON')); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function authenticate() {
  const result = await jsonRpc('/web/session/authenticate', {
    db: config.db,
    login: config.username,
    password: config.password
  });
  if (!result.result?.uid) throw new Error('Auth failed');
  return result.result;
}

async function call(model, method, args = [], kwargs = {}) {
  const result = await jsonRpc('/web/dataset/call_kw', { model, method, args, kwargs });
  if (result.error) throw new Error(result.error.data?.message || result.error.message);
  return result.result;
}

// ============================================
// ESTADO DE SINCRONIZACIÓN
// ============================================

function loadState() {
  try {
    if (fs.existsSync(config.stateFile)) {
      return JSON.parse(fs.readFileSync(config.stateFile, 'utf8'));
    }
  } catch (e) {}
  return { lastSync: null, products: {} };
}

function saveState(state) {
  fs.writeFileSync(config.stateFile, JSON.stringify(state, null, 2));
}

// ============================================
// SINCRONIZACIÓN
// ============================================

async function syncProducts(state) {
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const changes = { created: [], updated: [], priceChanges: [] };

  // Construir dominio de búsqueda
  let domain = [];
  if (state.lastSync) {
    domain = [['write_date', '>', state.lastSync]];
  }

  // Obtener productos modificados
  const products = await call('product.product', 'search_read', [
    domain,
    ['id', 'name', 'default_code', 'standard_price', 'list_price', 'write_date', 'create_date']
  ], { order: 'write_date desc' });

  for (const product of products) {
    const prevProduct = state.products[product.id];

    if (!prevProduct) {
      // Producto nuevo o primera sync
      changes.created.push({
        id: product.id,
        name: product.name,
        code: product.default_code,
        price: product.standard_price
      });
    } else {
      // Verificar si cambió el precio
      if (prevProduct.standard_price !== product.standard_price) {
        changes.priceChanges.push({
          id: product.id,
          name: product.name,
          code: product.default_code,
          oldPrice: prevProduct.standard_price,
          newPrice: product.standard_price,
          change: ((product.standard_price - prevProduct.standard_price) / prevProduct.standard_price * 100).toFixed(2) + '%'
        });
      }

      // Otros cambios
      if (prevProduct.write_date !== product.write_date) {
        changes.updated.push({
          id: product.id,
          name: product.name,
          code: product.default_code
        });
      }
    }

    // Guardar estado actual del producto
    state.products[product.id] = {
      name: product.name,
      default_code: product.default_code,
      standard_price: product.standard_price,
      list_price: product.list_price,
      write_date: product.write_date
    };
  }

  state.lastSync = now;
  return changes;
}

// ============================================
// CALLBACKS (Personalizar según necesidad)
// ============================================

function onPriceChange(changes) {
  // Aquí puedes:
  // - Enviar a Supabase
  // - Llamar un webhook externo
  // - Enviar notificación
  // - Actualizar otra base de datos

  console.log('\n🔔 CAMBIOS DE PRECIO DETECTADOS:');
  changes.forEach(c => {
    console.log(`   ${c.name} (${c.code}): $${c.oldPrice} → $${c.newPrice} (${c.change})`);
  });

  // Ejemplo: Enviar a un webhook
  // sendToWebhook('https://tu-api.com/webhook/price-change', changes);
}

function onNewProduct(products) {
  console.log('\n📦 PRODUCTOS NUEVOS:');
  products.forEach(p => {
    console.log(`   ${p.name} (${p.code}) - $${p.price}`);
  });
}

// ============================================
// MAIN
// ============================================

async function runSync() {
  const timestamp = new Date().toISOString();
  console.log(`\n⏰ [${timestamp}] Sincronizando...`);

  try {
    await authenticate();

    const state = loadState();
    const isFirstRun = !state.lastSync;

    if (isFirstRun) {
      console.log('   Primera sincronización - cargando todos los productos...');
    } else {
      console.log(`   Buscando cambios desde: ${state.lastSync}`);
    }

    const changes = await syncProducts(state);
    saveState(state);

    // Reportar cambios
    if (isFirstRun) {
      console.log(`   ✅ Cargados ${Object.keys(state.products).length} productos`);
    } else {
      const hasChanges = changes.priceChanges.length > 0 ||
                         changes.created.length > 0 ||
                         changes.updated.length > 0;

      if (hasChanges) {
        if (changes.priceChanges.length > 0) {
          onPriceChange(changes.priceChanges);
        }
        if (changes.created.length > 0) {
          onNewProduct(changes.created);
        }
        if (changes.updated.length > 0) {
          console.log(`\n✏️ Productos actualizados: ${changes.updated.length}`);
        }
      } else {
        console.log('   ✅ Sin cambios');
      }
    }

    return changes;
  } catch (err) {
    console.error('   ❌ Error:', err.message);
    throw err;
  }
}

async function main() {
  const watchMode = process.argv.includes('--watch');

  console.log('═'.repeat(50));
  console.log('ODOO SYNC - Detección de Cambios por Polling');
  console.log('═'.repeat(50));
  console.log('URL:', config.url);
  console.log('Modo:', watchMode ? `Continuo (cada ${config.pollInterval / 1000}s)` : 'Una vez');

  if (watchMode) {
    // Ejecutar inmediatamente
    await runSync();

    // Luego cada intervalo
    setInterval(runSync, config.pollInterval);

    console.log('\n👀 Observando cambios... (Ctrl+C para salir)');
  } else {
    await runSync();
    console.log('\n✅ Sincronización completada');
  }
}

main().catch(console.error);
