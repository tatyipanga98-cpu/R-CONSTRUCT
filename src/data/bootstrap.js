import { createSupabaseRuntime } from './supabase-runtime.js';

try {
  const config = window.RC_CONFIG || {};
  window.RC_RUNTIME = createSupabaseRuntime(config);
  window.dispatchEvent(new CustomEvent('rc-runtime-ready'));
} catch (error) {
  window.RC_RUNTIME_ERROR = error;
  window.dispatchEvent(new CustomEvent('rc-runtime-error', { detail: error.message }));
}
