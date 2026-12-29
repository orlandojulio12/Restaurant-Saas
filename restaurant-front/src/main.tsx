import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import './index.css'
import App from './App'
import { ProveedorSesion } from './features/auth/SesionContext'
import { reanudarCola, registrarColaPedidos } from './lib/colaPedidos'
import { opcionesPersistencia, VIDA_CACHE } from './lib/persistencia'

const cliente = new QueryClient({
  defaultOptions: {
    queries: {
      // En sala se cambia de pantalla constantemente; refrescar en cada vuelta
      // hace parpadear datos que no han cambiado.
      refetchOnWindowFocus: false,
      staleTime: 10_000,
      retry: 1,
      // Lo guardado en el móvil tiene que seguir en memoria tanto como dura
      // guardado, o se perdería al restaurarlo.
      gcTime: VIDA_CACHE,
    },
  },
})

// Antes de restaurar la caché: los pedidos en cola guardados necesitan su
// función para poder reanudarse.
registrarColaPedidos(cliente)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={cliente}
      persistOptions={opcionesPersistencia}
      // Lo que quedó en cola al cerrar se envía al abrir, si hay señal.
      onSuccess={() => reanudarCola(cliente)}
    >
      <ProveedorSesion>
        <App />
      </ProveedorSesion>
    </PersistQueryClientProvider>
  </StrictMode>,
)
