import { render } from 'preact';
import { App } from './components/App';
import { createClient } from './clients';
import { platformName } from './desktop';
import { Gallery } from './gallery';
import './styles.css';

document.documentElement.dataset.platform = platformName();
const root = document.getElementById('app')!;
const client = createClient();

const wantsGallery = () => new URLSearchParams(location.search).has('gallery') || location.hash === '#gallery';

function show() {
  if (wantsGallery()) render(<Gallery />, root);
  else client.then((ready) => render(<App client={ready} />, root));
}

window.addEventListener('hashchange', show);
show();
