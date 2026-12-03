/**
 * Sistema de Extensões de API do Alliar CRM
 *
 * Re-exporta do módulo de notificações para manter compatibilidade.
 * Todas as definições de extensões e o ExtensionManager vivem agora em
 * src/lib/notifications.ts.
 */

export {
  extensionManager,
  type ExtensionProviderDefinition,
  type ExtensionInstance,
  type ExtensionConfig,
  type ExtensionEventType,
  EXTENSION_DEFINITIONS,
} from "@/lib/notifications";
