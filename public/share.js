document.querySelector('#copy-link')?.addEventListener('click',async()=>{
  const field=document.querySelector('#patient-url');
  const status=document.querySelector('#copy-status');
  try {await navigator.clipboard.writeText(field.value);status.textContent='Link copied.';}
  catch {field.select();status.textContent='The link is selected. Copy it with your keyboard.';}
});
