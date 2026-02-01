/**
 * React Hooks para Odoo Products
 *
 * Ejemplo de uso con React Query para manejar estado y caché.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getOdooClient, OdooProduct } from './odoo-client';

// ============================================
// HOOKS
// ============================================

/**
 * Hook para obtener lista de productos
 */
export function useOdooProducts(options?: {
  domain?: any[];
  limit?: number;
  enabled?: boolean;
}) {
  const { domain = [], limit = 100, enabled = true } = options || {};

  return useQuery({
    queryKey: ['odoo-products', domain, limit],
    queryFn: async () => {
      const client = getOdooClient();
      return client.getProducts(domain, [], limit);
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutos
  });
}

/**
 * Hook para obtener producto por código
 */
export function useOdooProductByCode(code: string | null) {
  return useQuery({
    queryKey: ['odoo-product', code],
    queryFn: async () => {
      if (!code) return null;
      const client = getOdooClient();
      return client.getProductByCode(code);
    },
    enabled: !!code,
  });
}

/**
 * Hook para crear producto
 */
export function useCreateOdooProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: Partial<OdooProduct> & { name: string }) => {
      const client = getOdooClient();
      return client.createProduct(data);
    },
    onSuccess: () => {
      // Invalidar caché de productos
      queryClient.invalidateQueries({ queryKey: ['odoo-products'] });
    },
  });
}

/**
 * Hook para actualizar producto
 */
export function useUpdateOdooProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ ids, data }: { ids: number | number[]; data: Partial<OdooProduct> }) => {
      const client = getOdooClient();
      return client.updateProduct(ids, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['odoo-products'] });
    },
  });
}

/**
 * Hook para eliminar producto
 */
export function useDeleteOdooProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (ids: number | number[]) => {
      const client = getOdooClient();
      return client.deleteProduct(ids);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['odoo-products'] });
    },
  });
}

/**
 * Hook para obtener categorías
 */
export function useOdooCategories(limit = 100) {
  return useQuery({
    queryKey: ['odoo-categories', limit],
    queryFn: async () => {
      const client = getOdooClient();
      return client.getCategories([], limit);
    },
    staleTime: 30 * 60 * 1000, // 30 minutos (cambian poco)
  });
}

/**
 * Hook para test de conexión
 */
export function useOdooConnectionTest() {
  return useQuery({
    queryKey: ['odoo-connection-test'],
    queryFn: async () => {
      const client = getOdooClient();
      return client.testConnection();
    },
    retry: false,
    staleTime: Infinity, // No refetch automático
  });
}

// ============================================
// EJEMPLO DE USO EN COMPONENTE
// ============================================

/*
import { useOdooProducts, useCreateOdooProduct } from './use-odoo-products';

function ProductList() {
  // Obtener productos de la categoría "Ingredientes"
  const { data: products, isLoading, error } = useOdooProducts({
    domain: [['categ_id', 'ilike', 'Ingredientes']],
    limit: 50,
  });

  const createProduct = useCreateOdooProduct();

  if (isLoading) return <div>Cargando...</div>;
  if (error) return <div>Error: {error.message}</div>;

  return (
    <div>
      <h1>Productos</h1>
      <ul>
        {products?.map((p) => (
          <li key={p.id}>
            {p.name} - ${p.standard_price}
          </li>
        ))}
      </ul>

      <button
        onClick={() =>
          createProduct.mutate({
            name: 'Nuevo Producto',
            default_code: 'NEW-001',
            standard_price: 10.0,
            list_price: 15.0,
          })
        }
      >
        Crear Producto
      </button>
    </div>
  );
}
*/
