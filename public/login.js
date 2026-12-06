const password = document.getElementById('password');
const toggle = document.getElementById('toggle-password');

toggle.addEventListener('click', () => {
  const reveal = password.type === 'password';
  password.type = reveal ? 'text' : 'password';
  const action = reveal ? 'Hide' : 'Show';
  toggle.textContent = action;
  toggle.setAttribute('aria-label', action + ' password');
});
toggle.hidden = false;
