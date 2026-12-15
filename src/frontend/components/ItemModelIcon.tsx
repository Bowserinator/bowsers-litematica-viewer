/** Renders a Minecraft item or block icon via the shared Deepslate item renderer. */

import React, { useEffect, useState } from 'react';
import type { BiomeDefinition } from '../../common/types';
import { renderItemIconAsync, renderItemIconSync } from '../viewer/itemRenderer';
import type { ResourcePackManager } from '../viewer/resourcePack';

interface ItemModelIconProps {
  itemId: string;
  alt: string;
  biome: BiomeDefinition;
  resourcePack: ResourcePackManager;
  packVersion: number;
  size: number;
  className?: string;
}

export const ItemModelIcon: React.FC<ItemModelIconProps> = ({
  itemId,
  alt,
  biome,
  resourcePack,
  packVersion,
  size,
  className = '',
}) => {
  const [src, setSrc] = useState<string>(() =>
    renderItemIconSync(resourcePack, itemId, biome, size),
  );

  useEffect(() => {
    let cancelled = false;
    setSrc(renderItemIconSync(resourcePack, itemId, biome, size));
    void renderItemIconAsync(resourcePack, itemId, biome, size).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [itemId, biome, resourcePack, packVersion, size]);

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={className}
      style={{ imageRendering: 'pixelated' }}
    />
  );
};
