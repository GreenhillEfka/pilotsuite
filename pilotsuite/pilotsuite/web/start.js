// Allow the host's Ingress iframe to become visible before waiting on the module graph.
window.addEventListener('load',()=>{
  const status=document.getElementById('pilotsuite-start-status');
  const retry=document.getElementById('refresh');
  const pending=setTimeout(()=>{
    status.textContent='PilotSuite lädt die Oberfläche noch. Bei Bedarf kannst du sie erneut laden.';
    retry.disabled=false; retry.textContent='Erneut laden'; retry.onclick=()=>location.reload();
  },9000);
  import('./bootstrap.mjs').then(()=>{
    clearTimeout(pending);
    retry.onclick=null;retry.textContent='Zonen aktualisieren';
  },()=>{
    clearTimeout(pending);
    status.textContent='PilotSuite konnte die Oberfläche nicht vollständig laden. Bitte erneut laden.';
    retry.disabled=false; retry.textContent='Erneut laden'; retry.onclick=()=>location.reload();
  });
},{once:true});
