document.addEventListener('DOMContentLoaded', () => {
  const themeToggle = document.getElementById('themeToggle');
  if (!themeToggle) return;

  // Update button presentation based on theme
  function updateToggleIcon(isLight) {
    themeToggle.innerText = isLight ? '☀️' : '🌙';
    themeToggle.setAttribute('aria-label', isLight ? 'Activate Dark Theme' : 'Activate Light Theme');
  }

  // Read actual class state (which was set inline in <head>)
  const isLight = document.documentElement.classList.contains('light-theme');
  updateToggleIcon(isLight);

  // Set click handler
  themeToggle.addEventListener('click', () => {
    const isLightNow = document.documentElement.classList.toggle('light-theme');
    localStorage.setItem('theme', isLightNow ? 'light' : 'dark');
    updateToggleIcon(isLightNow);
  });
});
