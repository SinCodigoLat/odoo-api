/**
 * Odoo JSON-RPC Client for TypeScript (React/Vite)
 *
 * Probado con: Odoo 18, 19 (saas-19.1)
 * Última actualización: 29 Enero 2026
 *
 * Uso con Vite: requiere proxy en vite.config.ts para evitar CORS
 */

// ============================================
// TIPOS
// ============================================

export interface OdooConfig {
  url: string;
  database: string;
  username: string;
  password: string;
}

export interface OdooProduct {
  id: number;
  name: string;
  default_code: string | false;
  categ_id: [number, string] | false;
  standard_price: number;
  list_price: number;
  qty_available?: number;
  uom_id?: [number, string];
  active?: boolean;
}

export interface OdooCategory {
  id: number;
  name: string;
  complete_name: string;
  parent_id: [number, string] | false;
}

export interface OdooAuthResult {
  uid: number;
  session_id: string;
  username: string;
  name: string;
  company_id: [number, string];
}

interface OdooResponse<T> {
  jsonrpc: string;
  id: number;
  result?: T;
  error?: {
    code: number;
    message: string;
    data: {
      name: string;
      message: string;
      arguments: string[];
      debug: string;
    };
  };
}

// ============================================
// CLIENTE
// ============================================

class OdooClient {
  private config: OdooConfig;
  private sessionId: string | null = null;
  private sessionExpiry: number | null = null;
  private isAuthenticating = false;
  private authPromise: Promise<OdooAuthResult> | null = null;

  constructor(config: OdooConfig) {
    this.config = config;
  }

  /**
   * Autenticación con manejo de sesión y concurrencia
   */
  private async authenticate(): Promise<OdooAuthResult> {
    // Si tenemos sesión válida, retornarla
    if (this.sessionId && this.sessionExpiry && Date.now() < this.sessionExpiry) {
      return { uid: 0, session_id: this.sessionId } as OdooAuthResult;
    }

    // Si ya estamos autenticando, esperar
    if (this.isAuthenticating && this.authPromise) {
      return this.authPromise;
    }

    this.isAuthenticating = true;
    this.authPromise = this.performAuthentication();

    try {
      return await this.authPromise;
    } finally {
      this.isAuthenticating = false;
      this.authPromise = null;
    }
  }

  private async performAuthentication(): Promise<OdooAuthResult> {
    // Usar proxy en desarrollo para evitar CORS
    const baseUrl = import.meta.env?.DEV ? '/api/odoo' : this.config.url;

    const response = await fetch(`${baseUrl}/web/session/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: {
          db: this.config.database,
          login: this.config.username,
          password: this.config.password,
        },
        id: Date.now(),
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data: OdooResponse<OdooAuthResult> = await response.json();

    if (data.error) {
      throw new Error(`Odoo auth error: ${data.error.data?.message || data.error.message}`);
    }

    if (!data.result?.uid) {
      throw new Error('Authentication failed: No UID returned');
    }

    this.sessionId = data.result.session_id;
    this.sessionExpiry = Date.now() + 8 * 60 * 60 * 1000; // 8 horas

    return data.result;
  }

  /**
   * Llamada RPC genérica
   */
  private async callRPC<T>(model: string, method: string, args: any[] = [], kwargs: Record<string, any> = {}): Promise<T> {
    await this.authenticate();

    const baseUrl = import.meta.env?.DEV ? '/api/odoo' : this.config.url;

    const response = await fetch(`${baseUrl}/web/dataset/call_kw`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${this.sessionId}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: { model, method, args, kwargs },
        id: Date.now(),
      }),
    });

    if (!response.ok) {
      // Si es error de auth, limpiar sesión y reintentar
      if (response.status === 401 || response.status === 403) {
        this.sessionId = null;
        this.sessionExpiry = null;
        return this.callRPC(model, method, args, kwargs);
      }
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data: OdooResponse<T> = await response.json();

    if (data.error) {
      throw new Error(`Odoo RPC error: ${data.error.data?.message || data.error.message}`);
    }

    return data.result as T;
  }

  // ============================================
  // PRODUCTOS
  // ============================================

  async getProducts(
    domain: any[] = [],
    fields: string[] = [],
    limit = 100,
    offset = 0
  ): Promise<OdooProduct[]> {
    const defaultFields = ['id', 'name', 'default_code', 'categ_id', 'standard_price', 'list_price', 'qty_available'];
    return this.callRPC<OdooProduct[]>(
      'product.product',
      'search_read',
      [domain, fields.length ? fields : defaultFields, offset, limit]
    );
  }

  async getProductByCode(code: string): Promise<OdooProduct | null> {
    const products = await this.getProducts([['default_code', '=', code]], [], 1);
    return products.length ? products[0] : null;
  }

  async getProductById(id: number): Promise<OdooProduct | null> {
    const products = await this.callRPC<OdooProduct[]>(
      'product.product',
      'read',
      [[id], ['id', 'name', 'default_code', 'categ_id', 'standard_price', 'list_price']]
    );
    return products.length ? products[0] : null;
  }

  async createProduct(data: Partial<OdooProduct> & { name: string }): Promise<number> {
    // Odoo 19 usa is_storable en lugar de detailed_type
    const productData = {
      ...data,
      is_storable: true,
    };
    return this.callRPC<number>('product.template', 'create', [productData]);
  }

  async updateProduct(ids: number | number[], data: Partial<OdooProduct>): Promise<boolean> {
    const idsArray = Array.isArray(ids) ? ids : [ids];
    return this.callRPC<boolean>('product.template', 'write', [idsArray, data]);
  }

  async deleteProduct(ids: number | number[]): Promise<boolean> {
    const idsArray = Array.isArray(ids) ? ids : [ids];
    return this.callRPC<boolean>('product.template', 'unlink', [idsArray]);
  }

  async countProducts(domain: any[] = []): Promise<number> {
    return this.callRPC<number>('product.product', 'search_count', [domain]);
  }

  // ============================================
  // CATEGORÍAS
  // ============================================

  async getCategories(domain: any[] = [], limit = 100): Promise<OdooCategory[]> {
    return this.callRPC<OdooCategory[]>(
      'product.category',
      'search_read',
      [domain, ['id', 'name', 'complete_name', 'parent_id']],
      { limit }
    );
  }

  async createCategory(name: string, parentId?: number): Promise<number> {
    return this.callRPC<number>(
      'product.category',
      'create',
      [{ name, parent_id: parentId || false }]
    );
  }

  // ============================================
  // UTILIDADES
  // ============================================

  isSessionValid(): boolean {
    return !!(this.sessionId && this.sessionExpiry && Date.now() < this.sessionExpiry);
  }

  clearSession(): void {
    this.sessionId = null;
    this.sessionExpiry = null;
  }

  async testConnection(): Promise<{ success: boolean; message: string; data?: any }> {
    try {
      await this.authenticate();
      const productCount = await this.countProducts();
      const categories = await this.getCategories([], 5);

      return {
        success: true,
        message: 'Connection successful',
        data: { productCount, categoryCount: categories.length },
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}

// ============================================
// SINGLETON Y EXPORT
// ============================================

let odooClient: OdooClient | null = null;

export const getOdooClient = (config?: Partial<OdooConfig>): OdooClient => {
  const defaultConfig: OdooConfig = {
    url: import.meta.env?.VITE_ODOO_URL || '',
    database: import.meta.env?.VITE_ODOO_DATABASE || '',
    username: import.meta.env?.VITE_ODOO_USERNAME || '',
    password: import.meta.env?.VITE_ODOO_PASSWORD || '',
  };

  const finalConfig = { ...defaultConfig, ...config };

  if (!odooClient) {
    odooClient = new OdooClient(finalConfig);
  }

  return odooClient;
};

export const isOdooConfigured = (): boolean => {
  return !!(
    import.meta.env?.VITE_ODOO_URL &&
    import.meta.env?.VITE_ODOO_DATABASE &&
    import.meta.env?.VITE_ODOO_USERNAME &&
    import.meta.env?.VITE_ODOO_PASSWORD
  );
};

export default OdooClient;
