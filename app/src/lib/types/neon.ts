// Tipos mínimos de los errores y eventos del cliente de Neon (misma forma que supabase-js).
export interface AuthError {
  message: string;
  code?: string;
  status?: number;
  name?: string;
}
export interface PostgrestError {
  message: string;
  details?: string;
  hint?: string;
  code?: string;
}
export type AuthChangeEvent =
  | 'INITIAL_SESSION'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | 'PASSWORD_RECOVERY';
