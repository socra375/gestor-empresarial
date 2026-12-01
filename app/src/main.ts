import { mount } from 'svelte';
// Fuentes servidas desde el propio sitio (no desde Google Fonts): así la IP
// de cada visitante no se comparte con un tercero.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-700.css';
import '@fontsource/gabarito/latin-500.css';
import '@fontsource/gabarito/latin-600.css';
import '@fontsource/gabarito/latin-700.css';
import './theme.css';
import './app.css';
import App from './App.svelte';
import { initTheme } from './lib/theme';

const target = document.getElementById('app');
if (!target) {
  throw new Error('No se encontró #app en index.html');
}

initTheme();
const app = mount(App, { target });

export default app;
