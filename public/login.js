const picker = document.querySelector('#account-picker');
const choice = document.querySelector('#staff-choice');
const customAccount = document.querySelector('#custom-account');
const username = document.querySelector('#staff-username');

function syncAccount() {
  const custom = choice.value === '';
  customAccount.hidden = !custom;
  username.disabled = !custom;
  if (custom) choice.removeAttribute('name');
  else choice.name = 'login';
}

choice.addEventListener('change', () => {
  syncAccount();
  if (!username.disabled) username.focus();
});
choice.disabled = false;
picker.hidden = false;
syncAccount();
window.addEventListener('pageshow', syncAccount);
