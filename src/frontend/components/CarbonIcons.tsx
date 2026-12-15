import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const BaseIcon: React.FC<IconProps & { children: React.ReactNode }> = ({
  size = 16,
  className = '',
  children,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="currentColor"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    {children}
  </svg>
);

export const IconFolderOpen: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M27.4 13H26V9a2 2 0 0 0-2-2H14.8l-3.4-3.4A2 2 0 0 0 10 3H4a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h21.4a2 2 0 0 0 1.9-1.4l2.6-10A2 2 0 0 0 27.4 13ZM4 5h6l3.4 3.4.6.6h10v4H9.4a2 2 0 0 0-1.9 1.4L4 23.7Zm21.4 20H5.8l3.5-10h18.1Z" />
  </BaseIcon>
);

export const IconMenu: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4 6h24v2H4zM4 15h24v2H4zM4 24h24v2H4z" />
  </BaseIcon>
);

export const IconFolder: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M11.17 6l3.42 3.41.58.59H28v16H4V6h7.17m0-2H4a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H16l-3.41-3.41A2 2 0 0 0 11.17 4Z" />
  </BaseIcon>
);

export const IconCube: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path
      d="M16 3l12 6.5v13L16 29 4 22.5v-13zM4 9.5L16 16l12-6.5M16 16v13"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
  </BaseIcon>
);

export const IconExport: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M26 24v4H6v-4H4v4a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2v-4Z" />
    <path d="M6 12l1.4 1.4L15 5.8V22h2V5.8l7.6 7.6L26 12 16 2 6 12z" />
  </BaseIcon>
);

export const IconSearch: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M29 27.6 21.4 20a11 11 0 1 0-1.4 1.4L27.6 29ZM4 13a9 9 0 1 1 9 9 9 9 0 0 1-9-9Z" />
  </BaseIcon>
);

export const IconEye: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M30.9 15.6C29.4 10.6 23.8 6 16 6S2.6 10.6 1.1 15.6a1.1 1.1 0 0 0 0 .8C2.6 21.4 8.2 26 16 26s13.4-4.6 14.9-9.6a1.1 1.1 0 0 0 0-.8ZM16 24c-6.6 0-11.3-3.7-12.9-8 1.6-4.3 6.3-8 12.9-8s11.3 3.7 12.9 8c-1.6 4.3-6.3 8-12.9 8Z" />
    <path d="M16 10a6 6 0 1 0 6 6 6 6 0 0 0-6-6Zm0 10a4 4 0 1 1 4-4 4 4 0 0 1-4 4Z" />
  </BaseIcon>
);

export const IconEyeOff: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M5.2 22.5 3.8 21.1l2.7-2.7A16.5 16.5 0 0 1 1.1 16.4a1.1 1.1 0 0 1 0-.8C2.6 10.6 8.2 6 16 6a14.4 14.4 0 0 1 5.3 1l2.6-2.6 1.4 1.4-19.9 19.9L4 24.3ZM16 8c-6.6 0-11.3 3.7-12.9 8a14.7 14.7 0 0 0 4.9 5l3.2-3.2A6 6 0 0 1 17.8 11.2L19.6 9.4A12.3 12.3 0 0 0 16 8Z" />
    <path d="M30.9 15.6a15.8 15.8 0 0 0-4.4-5.7l-1.4 1.4a13.9 13.9 0 0 1 3.8 4.7c-1.6 4.3-6.3 8-12.9 8a12.5 12.5 0 0 1-3.9-.6l-1.6 1.6a14.7 14.7 0 0 0 5.5 1c7.8 0 13.4-4.6 14.9-9.6a1.1 1.1 0 0 0 0-.8Z" />
  </BaseIcon>
);

export const IconSettings: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M27 16.8v-1.6l2.4-1.8a1 1 0 0 0 .2-1.3l-2.3-4a1 1 0 0 0-1.2-.4l-2.8 1.1a11 11 0 0 0-1.4-.8L21.5 5a1 1 0 0 0-1-.9h-5a1 1 0 0 0-1 .9l-.4 3a11 11 0 0 0-1.4.8L9.9 7.7a1 1 0 0 0-1.2.4l-2.3 4a1 1 0 0 0 .2 1.3L9 15.2v1.6l-2.4 1.8a1 1 0 0 0-.2 1.3l2.3 4a1 1 0 0 0 1.2.4l2.8-1.1a11 11 0 0 0 1.4.8l.4 3a1 1 0 0 0 1 .9h5a1 1 0 0 0 1-.9l.4-3a11 11 0 0 0 1.4-.8l2.8 1.1a1 1 0 0 0 1.2-.4l2.3-4a1 1 0 0 0-.2-1.3ZM16 21a5 5 0 1 1 5-5 5 5 0 0 1-5 5Z" />
  </BaseIcon>
);

export const IconOrbit: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 4a12 12 0 1 0 12 12A12 12 0 0 0 16 4Zm0 22a10 10 0 1 1 10-10 10 10 0 0 1-10 10Z" />
    <path d="M16 10a6 6 0 1 0 6 6 6 6 0 0 0-6-6Zm0 10a4 4 0 1 1 4-4 4 4 0 0 1-4 4Z" />
  </BaseIcon>
);

export const IconFirstPerson: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 4a4 4 0 1 0 4 4 4 4 0 0 0-4-4Zm0 6a2 2 0 1 1 2-2 2 2 0 0 1-2 2Z" />
    <path d="M22 14h-12a2 2 0 0 0-2 2v6h2v-6h2v12h2v-6h4v6h2V16h2v6h2v-6a2 2 0 0 0-2-2Z" />
  </BaseIcon>
);

export const IconLayers: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 4 2 11l14 7 14-7Zm0 11.8L6.5 11 16 6.2 25.5 11Z" />
    <path d="M2 17l14 7 14-7-2.2-1.1L16 21.8 4.2 15.9Z" />
    <path d="M2 22l14 7 14-7-2.2-1.1L16 26.8 4.2 20.9Z" />
  </BaseIcon>
);

export const IconRuler: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M29.4 9.6 22.4 2.6a2 2 0 0 0-2.8 0l-17 17a2 2 0 0 0 0 2.8l7 7a2 2 0 0 0 2.8 0l17-17a2 2 0 0 0 0-2.8ZM11 28 4 21l3-3 3 3 1.4-1.4-3-3 2.6-2.6 2 2 1.4-1.4-2-2 2.6-2.6 3 3 1.4-1.4-3-3 2.6-2.6 2 2 1.4-1.4-2-2L21 4l7 7Z" />
  </BaseIcon>
);

export const IconDisplay: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M28 4H4a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10v4H10v2h12v-2h-4v-4h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm0 18H4V6h24Z" />
  </BaseIcon>
);

export const IconChecklist: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 7h14v2H16zM16 15h14v2H16zM16 23h14v2H16z" />
    <path d="M6.5 11.4 3 7.9l1.4-1.4 2.1 2.1 4.1-4.1L12 5.9ZM6.5 19.4 3 15.9l1.4-1.4 2.1 2.1 4.1-4.1L12 13.9ZM6.5 27.4 3 23.9l1.4-1.4 2.1 2.1 4.1-4.1L12 21.9Z" />
  </BaseIcon>
);

export const IconCamera: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M29 26H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h6.4l1.7-3.4A1 1 0 0 1 12 4h8a1 1 0 0 1 .9.6L22.6 8H29a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1ZM4 24h24V10h-6.6l-2-4h-6.8l-2 4H4Z" />
    <path d="M16 12a5 5 0 1 0 5 5 5 5 0 0 0-5-5Zm0 8a3 3 0 1 1 3-3 3 3 0 0 1-3 3Z" />
  </BaseIcon>
);

export const IconVideo: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M21 26H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h17a2 2 0 0 1 2 2v4.1l5.4-3.6A1 1 0 0 1 30 9.3v13.4a1 1 0 0 1-1.6.8L23 19.9V24a2 2 0 0 1-2 2ZM4 8v16h17v-7.9l7 4.7V11.2l-7 4.7V8Z" />
  </BaseIcon>
);

export const IconMaximize: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M21 4h7v7h-2V7.4l-6.3 6.3-1.4-1.4L24.6 6H21ZM11 28H4v-7h2v3.6l6.3-6.3 1.4 1.4L7.4 26H11Z" />
  </BaseIcon>
);

export const IconMinimize: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M19 13h7v-2h-3.6l6.3-6.3-1.4-1.4L21 9.6V6h-2ZM13 19H6v2h3.6l-6.3 6.3 1.4 1.4L11 22.4V26h2Z" />
  </BaseIcon>
);

export const IconAdd: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M17 15V7h-2v8H7v2h8v8h2v-8h8v-2h-8z" />
  </BaseIcon>
);

export const IconSubtract: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M7 15h18v2H7z" />
  </BaseIcon>
);

export const IconFitToScreen: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M22 10H10v12h12Zm-2 10h-8v-8h8ZM4 4h6v2H6v4H4ZM28 4h-6v2h4v4h2ZM4 28h6v-2H6v-4H4ZM28 28h-6v-2h4v-4h2Z" />
  </BaseIcon>
);

export const IconReset: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M18 28A12 12 0 1 0 6 16v6.2l-3.6-3.6L1 20l6 6 6-6-1.4-1.4L8 22.2V16a10 10 0 1 1 10 10Z" />
  </BaseIcon>
);

export const IconChevronUp: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 10 26 20 24.6 21.4 16 12.8 7.4 21.4 6 20z" />
  </BaseIcon>
);

export const IconChevronDown: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 22 6 12 7.4 10.6 16 19.2 24.6 10.6 26 12z" />
  </BaseIcon>
);

export const IconClose: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M24 9.4 22.6 8 16 14.6 9.4 8 8 9.4l6.6 6.6L8 22.6 9.4 24l6.6-6.6 6.6 6.6 1.4-1.4-6.6-6.6z" />
  </BaseIcon>
);

export const IconCopy: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M28 10v18H10V10h18m0-2H10a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2Z" />
    <path d="M4 18H2V4a2 2 0 0 1 2-2h14v2H4Z" />
  </BaseIcon>
);

export const IconSave: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M27.7 9.3l-5-5A1 1 0 0 0 22 4H6a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2V10a1 1 0 0 0-.3-.7ZM12 6h8v4h-8Zm8 20h-8v-8h8Zm2 0v-8a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8H6V6h4v4a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V6.4l4 4V26Z" />
  </BaseIcon>
);

export const IconRegions: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M28 4H4a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm0 10H14V6h14ZM4 6h8v20H4Zm10 20V16h14v10Z" />
  </BaseIcon>
);

export const IconWarning: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 2a14 14 0 1 0 14 14A14 14 0 0 0 16 2Zm0 26a12 12 0 1 1 12-12 12 12 0 0 1-12 12Z" />
    <path d="M15 8h2v11h-2zM16 22a1.5 1.5 0 1 0 1.5 1.5A1.5 1.5 0 0 0 16 22Z" />
  </BaseIcon>
);

export const IconBiome: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M16 3C10 7 6 12.5 6 18a10 10 0 0 0 20 0c0-5.5-4-11-10-15Zm0 23a8 8 0 0 1-8-8c0-4.3 3-8.7 8-12.3 5 3.6 8 8 8 12.3a8 8 0 0 1-8 8Z" />
    <path d="M15 12h2v15h-2z" />
  </BaseIcon>
);
