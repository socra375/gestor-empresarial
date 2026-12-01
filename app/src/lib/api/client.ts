// Reexporta el cliente único de Neon para que cada archivo de
// app/src/lib/api/*.ts importe siempre de aquí (nunca directo de
// ../neon/client) — así las pruebas mockean un solo punto y el día que
// haga falta envolver el cliente (logging, retries, lo que sea) es un
// cambio en un solo lugar.
export { neon, isNeonConfigured, checkDatabaseIdentity, clearJwtCache } from '../neon/client';
