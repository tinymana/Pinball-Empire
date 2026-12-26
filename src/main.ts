import '@fontsource/limelight/400.css';
import '@fontsource-variable/josefin-sans/index.css';
import './ui/app.css';
import { App } from './ui/app';

const root = document.getElementById('app')!;
const app = new App(root);
app.boot().catch((e: unknown) => {
  console.error(e);
  root.innerHTML = '<div class="layer"><div class="loading"><p>Pinball Empire couldn’t start. It needs a browser with 3D graphics (WebGL 2) turned on. Try updating your browser, or reload the page.</p></div></div>';
});
// Development and test access to the running game.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) (window as unknown as { app: App }).app = app;
