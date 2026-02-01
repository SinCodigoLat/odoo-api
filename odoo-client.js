/**
 * Odoo JSON-RPC Client for Node.js
 *
 * Probado con: Odoo 18, 19 (saas-19.1)
 * Última actualización: 29 Enero 2026
 */

const https = require('https');

class OdooClient {
  constructor(config) {
    this.url = config.url;
    this.db = config.db;
    this.username = config.username;
    this.password = config.password;
    this.sessionCookie = null;
    this.uid = null;
  }

  /**
   * Ejecuta una llamada JSON-RPC a Odoo
   */
  async jsonRpc(endpoint, params) {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: params,
        id: Date.now()
      });

      const url = new URL(this.url);
      const headers = {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      };

      if (this.sessionCookie) {
        headers['Cookie'] = this.sessionCookie;
      }

      const options = {
        hostname: url.hostname,
        path: endpoint,
        method: 'POST',
        headers: headers
      };

      const req = https.request(options, (res) => {
        let body = '';

        // Capturar cookie de sesión
        const setCookie = res.headers['set-cookie'];
        if (setCookie) {
          const sid = setCookie.find(c => c.startsWith('session_id='));
          if (sid) this.sessionCookie = sid.split(';')[0];
        }

        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(new Error(`Invalid JSON. Status: ${res.statusCode}, Body: ${body.substring(0, 300)}`));
          }
        });
      });

      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }

  /**
   * Autenticación con Odoo
   */
  async authenticate() {
    const result = await this.jsonRpc('/web/session/authenticate', {
      db: this.db,
      login: this.username,
      password: this.password
    });

    if (result.error) {
      throw new Error('Auth error: ' + (result.error.data?.message || result.error.message));
    }

    if (!result.result?.uid) {
      throw new Error('Auth failed: No UID returned');
    }

    this.uid = result.result.uid;
    return result.result;
  }

  /**
   * Ejecuta un método en un modelo de Odoo
   */
  async callModel(model, method, args = [], kwargs = {}) {
    if (!this.sessionCookie) {
      await this.authenticate();
    }

    const result = await this.jsonRpc('/web/dataset/call_kw', {
      model,
      method,
      args,
      kwargs
    });

    if (result.error) {
      throw new Error(`Odoo error: ${result.error.data?.message || result.error.message}`);
    }

    return result.result;
  }

  // ============================================
  // PRODUCTOS
  // ============================================

  /**
   * Obtener productos
   * @param {Array} domain - Filtros (ej: [['categ_id', 'ilike', 'Ingredientes']])
   * @param {Array} fields - Campos a retornar
   * @param {number} limit - Límite de resultados
   */
  async getProducts(domain = [], fields = [], limit = 100) {
    const defaultFields = ['id', 'name', 'default_code', 'categ_id', 'standard_price', 'list_price'];
    return this.callModel('product.product', 'search_read', [domain, fields.length ? fields : defaultFields], { limit });
  }

  /**
   * Obtener producto por código
   */
  async getProductByCode(code) {
    const products = await this.getProducts([['default_code', '=', code]], [], 1);
    return products.length ? products[0] : null;
  }

  /**
   * Crear producto (usa product.template)
   * @param {Object} data - Datos del producto
   */
  async createProduct(data) {
    // Asegurar que sea almacenable (Odoo 19)
    if (!data.is_storable && !data.detailed_type && !data.type) {
      data.is_storable = true;
    }
    return this.callModel('product.template', 'create', [data]);
  }

  /**
   * Actualizar producto
   * @param {Array|number} ids - ID(s) del producto
   * @param {Object} data - Datos a actualizar
   */
  async updateProduct(ids, data) {
    const idsArray = Array.isArray(ids) ? ids : [ids];
    return this.callModel('product.template', 'write', [idsArray, data]);
  }

  /**
   * Eliminar producto
   * @param {Array|number} ids - ID(s) del producto
   */
  async deleteProduct(ids) {
    const idsArray = Array.isArray(ids) ? ids : [ids];
    return this.callModel('product.template', 'unlink', [idsArray]);
  }

  /**
   * Contar productos
   */
  async countProducts(domain = []) {
    return this.callModel('product.product', 'search_count', [domain]);
  }

  // ============================================
  // CATEGORÍAS
  // ============================================

  /**
   * Obtener categorías de productos
   */
  async getCategories(domain = [], limit = 100) {
    return this.callModel('product.category', 'search_read', [domain, ['id', 'name', 'complete_name', 'parent_id']], { limit });
  }

  /**
   * Crear categoría
   */
  async createCategory(name, parentId = false) {
    return this.callModel('product.category', 'create', [{ name, parent_id: parentId }]);
  }

  // ============================================
  // UTILIDADES
  // ============================================

  /**
   * Obtener información de la sesión actual
   */
  async getSessionInfo() {
    const result = await this.jsonRpc('/web/session/get_session_info', {});
    return result.result;
  }

  /**
   * Listar bases de datos disponibles
   */
  async listDatabases() {
    const result = await this.jsonRpc('/web/database/list', {});
    return result.result;
  }

  /**
   * Obtener módulos instalados
   */
  async getInstalledModules(limit = 50) {
    return this.callModel('ir.module.module', 'search_read',
      [[['state', '=', 'installed']], ['name', 'shortdesc']],
      { limit }
    );
  }

  /**
   * Test de conexión completo
   */
  async testConnection() {
    const results = {
      auth: false,
      products: false,
      categories: false,
      error: null
    };

    try {
      // Test auth
      const auth = await this.authenticate();
      results.auth = true;
      results.uid = auth.uid;
      results.username = auth.username;

      // Test products
      const productCount = await this.countProducts();
      results.products = true;
      results.productCount = productCount;

      // Test categories
      const categories = await this.getCategories([], 5);
      results.categories = true;
      results.categoryCount = categories.length;

    } catch (e) {
      results.error = e.message;
    }

    return results;
  }
}

module.exports = OdooClient;

// ============================================
// EJEMPLO DE USO
// ============================================
if (require.main === module) {
  const client = new OdooClient({
    url: process.env.ODOO_URL || 'https://TU-EMPRESA.odoo.com',
    db: process.env.ODOO_DB || 'tu-empresa',
    username: process.env.ODOO_USERNAME || 'tu-email@ejemplo.com',
    password: process.env.ODOO_PASSWORD || 'tu-password'
  });

  async function main() {
    console.log('Testing Odoo connection...\n');

    const test = await client.testConnection();
    console.log('Auth:', test.auth ? '✅' : '❌');
    console.log('Products:', test.products ? `✅ (${test.productCount})` : '❌');
    console.log('Categories:', test.categories ? `✅ (${test.categoryCount})` : '❌');

    if (test.error) {
      console.log('Error:', test.error);
    }

    if (test.products) {
      console.log('\nSample products:');
      const products = await client.getProducts([], [], 3);
      products.forEach(p => {
        console.log(`  - ${p.name} (${p.default_code || 'N/A'}) - $${p.standard_price}`);
      });
    }
  }

  main().catch(console.error);
}
