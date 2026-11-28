// Aplica el tema guardado antes de pintar la página (evita el destello).
(function(){var t='dark';try{var s=localStorage.getItem('lc.theme');if(s==='light'||s==='dark')t=s;}catch(e){}document.documentElement.setAttribute('data-theme',t);})();
