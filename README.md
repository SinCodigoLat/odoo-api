# Odoo JSON-RPC API Guide

Documentación completa para conectarse a Odoo vía API JSON-RPC.

**Probado con:** Odoo 18, 19 (saas-19.1)
**Última actualización:** 29 Enero 2026

## Contenido

1. [Conceptos Básicos](#conceptos-básicos)
2. [Autenticación](#autenticación)
3. [Operaciones CRUD](#operaciones-crud)
4. [Diferencias entre Versiones](#diferencias-entre-versiones)
5. [Cliente Node.js](#cliente-nodejs)
6. [Cliente TypeScript (React/Vite)](#cliente-typescript)
7. [Troubleshooting](#troubleshooting)

---

## Conceptos Básicos

### Odoo NO tiene API REST nativa

Odoo usa **JSON-RPC** (y XML-RPC), no REST. Los endpoints principales son:

| Endpoint | Uso |
|----------|-----|
| `/web/session/authenticate` | Login y obtener sesión |
| `/web/dataset/call_kw` | Ejecutar métodos de modelos |
| `/web/database/list` | Listar bases de datos |
| `/jsonrpc` | XML-RPC alternativo |

### Estructura de una llamada JSON-RPC

```json
{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.product",
    "method": "search_read",
    "args": [[], ["id", "name", "default_code"]],
    "kwargs": { "limit": 10 }
  },
  "id": 1
}
```

### Modelos principales

| Modelo | Descripción |
|--------|-------------|
| `product.template` | Plantilla de producto (para crear) |
| `product.product` | Variante de producto (para leer) |
| `product.category` | Categorías de productos |
| `res.partner` | Contactos/Clientes |
| `sale.order` | Órdenes de venta |
| `purchase.order` | Órdenes de compra |
| `stock.quant` | Inventario |

---

## Autenticación

### 1. Obtener sesión

```javascript
POST /web/session/authenticate

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "db": "nombre_base_datos",
    "login": "usuario@email.com",
    "password": "contraseña"
  },
  "id": 1
}
```

### 2. Respuesta exitosa

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "uid": 2,
    "session_id": "abc123...",
    "username": "usuario@email.com",
    "name": "Nombre Usuario",
    "company_id": [1, "Mi Empresa"]
  }
}
```

### 3. Usar sesión en siguientes llamadas

Incluir la cookie `session_id` en el header:

```javascript
headers: {
  'Content-Type': 'application/json',
  'Cookie': 'session_id=abc123...'
}
```

---

## Operaciones CRUD

### READ - Buscar productos

```javascript
POST /web/dataset/call_kw

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.product",
    "method": "search_read",
    "args": [
      [["categ_id", "ilike", "Ingredientes"]],  // dominio (filtros)
      ["id", "name", "default_code", "standard_price"]  // campos
    ],
    "kwargs": {
      "limit": 100,
      "offset": 0,
      "order": "name asc"
    }
  }
}
```

### CREATE - Crear producto

```javascript
// IMPORTANTE: Usar product.template para crear
POST /web/dataset/call_kw

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.template",
    "method": "create",
    "args": [{
      "name": "Harina de Trigo",
      "default_code": "MP-001",
      "is_storable": true,        // Odoo 19
      // "detailed_type": "product", // Odoo 18
      "categ_id": 6,
      "standard_price": 1.50,
      "list_price": 2.00
    }],
    "kwargs": {}
  }
}
```

### UPDATE - Actualizar producto

```javascript
POST /web/dataset/call_kw

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.template",
    "method": "write",
    "args": [
      [1],  // IDs a actualizar
      {
        "standard_price": 2.00,
        "list_price": 3.00
      }
    ],
    "kwargs": {}
  }
}
```

### DELETE - Eliminar producto

```javascript
POST /web/dataset/call_kw

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.template",
    "method": "unlink",
    "args": [[1, 2, 3]],  // IDs a eliminar
    "kwargs": {}
  }
}
```

### COUNT - Contar registros

```javascript
POST /web/dataset/call_kw

{
  "jsonrpc": "2.0",
  "method": "call",
  "params": {
    "model": "product.product",
    "method": "search_count",
    "args": [[["categ_id", "ilike", "Ingredientes"]]],
    "kwargs": {}
  }
}
```

---

## Diferencias entre Versiones

### Crear productos almacenables

| Versión | Campo | Valor |
|---------|-------|-------|
| Odoo 14-17 | `type` | `'product'` |
| Odoo 18 | `detailed_type` | `'product'` |
| **Odoo 19** | `is_storable` | `true` |

### Ejemplo por versión

```javascript
// Odoo 14-17
{ name: "Producto", type: "product" }

// Odoo 18
{ name: "Producto", detailed_type: "product" }

// Odoo 19 (actual)
{ name: "Producto", is_storable: true }
```

---

## Cliente Node.js

Ver archivo: `odoo-client.js`

```javascript
const https = require('https');

class OdooClient {
  constructor(config) {
    this.url = config.url;
    this.db = config.db;
    this.username = config.username;
    this.password = config.password;
    this.sessionCookie = null;
  }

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
            reject(new Error('Invalid JSON: ' + body.substring(0, 300)));
          }
        });
      });

      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }

  async authenticate() {
    const result = await this.jsonRpc('/web/session/authenticate', {
      db: this.db,
      login: this.username,
      password: this.password
    });

    if (result.error || !result.result?.uid) {
      throw new Error('Auth failed: ' + JSON.stringify(result.error || result));
    }

    return result.result;
  }

  async callModel(model, method, args = [], kwargs = {}) {
    const result = await this.jsonRpc('/web/dataset/call_kw', {
      model,
      method,
      args,
      kwargs
    });

    if (result.error) {
      throw new Error(result.error.data?.message || result.error.message);
    }

    return result.result;
  }

  // Métodos de conveniencia
  async getProducts(domain = [], fields = [], limit = 100) {
    return this.callModel('product.product', 'search_read', [domain, fields], { limit });
  }

  async createProduct(data) {
    return this.callModel('product.template', 'create', [data]);
  }

  async updateProduct(ids, data) {
    return this.callModel('product.template', 'write', [ids, data]);
  }

  async deleteProduct(ids) {
    return this.callModel('product.template', 'unlink', [ids]);
  }
}

module.exports = OdooClient;
```

---

## Cliente TypeScript

Ver archivo: `odoo-client.ts`

Incluye tipado completo y manejo de sesión con expiración.

---

## Troubleshooting

### Error: "Access Denied"

**Causas:**
1. Password incorrecto
2. Nombre de base de datos incorrecto
3. Usuario no existe
4. 2FA activado (no funciona con password normal)

**Solución:**
```javascript
// Verificar bases de datos disponibles
POST /web/database/list
{ "jsonrpc": "2.0", "method": "call", "params": {}, "id": 1 }
```

### Error: "Invalid field 'detailed_type'"

**Causa:** Usando campo de versión incorrecta

**Solución:**
- Odoo 19: usar `is_storable: true`
- Odoo 18: usar `detailed_type: 'product'`

### Error: 404 en product.product

**Causa:** Módulo de Inventario no instalado

**Solución:** Instalar módulo de Inventario o Ventas desde Aplicaciones

### Error: Certificate hostname mismatch

**Causa:** Instancia de desarrollo con SSL no configurado

**Solución (solo desarrollo):**
```javascript
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
```

### Error: Instancia no existe (redirect a /typo)

**Causa:** La instancia de desarrollo expiró o fue eliminada

**Solución:** Crear nueva instancia o usar credenciales de producción

---

## Credenciales de Prueba

Crea tu cuenta gratuita en [odoo.com](https://www.odoo.com/trial) para obtener credenciales de prueba.

```
URL:      https://TU-EMPRESA.odoo.com
DB:       tu-empresa
User:     tu-email@ejemplo.com
Password: tu-contraseña
Versión:  Odoo 18+ recomendado
```

---

## Referencias

- [Odoo External API Docs](https://www.odoo.com/documentation/17.0/developer/reference/external_api.html)
- [OCA REST Framework](https://github.com/OCA/rest-framework)
- [Odoo JSON-RPC Specification](https://www.jsonrpc.org/specification)

## Videos

- [Demo: Gestión de Inventarios con Odoo Enterprise y App Móvil](https://kommodo.ai/recordings/1iUD2wKFxoRWUkoyqh79?onlyRecording=1)
