import { Texture, type ITextureCreationOptions } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

/** Image texture that asks again when the connection drops, instead of staying blank for the whole session. */
export function netTexture(url: string, scene: Scene, options: ITextureCreationOptions): Texture {
  let tries = 0;
  const failed = () => {
    if (++tries > 5) return;
    setTimeout(() => { if (!scene.isDisposed && scene.textures.includes(t)) t.updateURL(`${url}?retry=${tries}`); }, 500 * tries * tries);
  };
  const t = new Texture(url, scene, { ...options, onError: failed });
  // updateURL loads through the delayed path, which keeps its own error handler
  (t as unknown as { _delayedOnError: () => void })._delayedOnError = failed;
  return t;
}
