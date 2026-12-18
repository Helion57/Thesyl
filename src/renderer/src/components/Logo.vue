<template>
  <span class="logo">
    <svg class="badge" width="31" height="22" viewBox="0 0 150 106" aria-hidden="true">
      <defs>
        <linearGradient id="ot-acc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ff3b30" />
          <stop offset="1" stop-color="#ff6a3d" />
        </linearGradient>
        <linearGradient id="ot-gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.25" />
          <stop offset="0.55" stop-color="#fff" stop-opacity="0" />
        </linearGradient>
      </defs>
      <rect width="150" height="106" rx="30" fill="url(#ot-acc)" />
      <rect width="150" height="106" rx="30" fill="url(#ot-gloss)" />
      <polygon class="tri" points="61,31 61,75 101,53" fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round" />
    </svg>
    <span class="word">Opentube</span>
  </span>
</template>

<style scoped>
.logo {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.badge {
  transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.3s;
}
.logo:hover .badge {
  transform: scale(1.08);
  filter: drop-shadow(0 2px 8px rgba(255, 90, 60, 0.55));
}
.tri {
  transform-box: fill-box;
  transform-origin: center;
  transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.logo:hover .tri {
  transform: translateX(3px);
}
.word {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.8px;
  color: var(--fg);
}
</style>
