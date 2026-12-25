import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/sofia-sans-extra-condensed/latin-700.css';
import '@fontsource/sofia-sans-extra-condensed/latin-800.css';
import '@fontsource/sofia-sans-extra-condensed/latin-900.css';
import './ui/styles.css';
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { audio } from '@/audio/AudioManager';
import { lang, T } from '@/core/i18n';
import { game } from '@/game/Game';
import { live, mission, radio, tel, ui } from '@/game/state';
import { input } from '@/input/InputManager';
import { save } from '@/save/SaveManager';
import { settings } from '@/settings/SettingsManager';
import { App } from '@/ui/App';
import { menuFrame } from '@/ui/nav';
import { applyNames } from '@/vehicles/catalog';

/** Keeps a readable screen if the interface itself fails. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const e = this.state.error;
    return e ? <div className="veil solid"><h1>{T('The interface stopped')}</h1><p>{e.message}</p><div className="stack"><button type="button" className="btn go" onClick={() => location.reload()}>{T('Reload the page')}</button></div></div> : this.props.children;
  }
}

if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { __SIM__: { game, ui, live, tel, mission, radio, input, save, settings, audio } });
const names = () => applyNames(settings.get().aircraftNames);
names();
settings.subscribe(names);
document.documentElement.lang = lang;
game.onMenuFrame = menuFrame;
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);
// The canvas instruments need the fonts before their first frame
void document.fonts.load('700 16px B612');
void document.fonts.load('800 40px "Sofia Sans Extra Condensed"');
void game.boot(document.getElementById('view') as HTMLCanvasElement);
