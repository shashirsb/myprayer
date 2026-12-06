// A4 receipt page: the clearly named print action opens the browser print dialog (choose an A4 printer, or Save as PDF).
document.querySelector('[data-a4-print]')?.addEventListener('click', () => window.print());
