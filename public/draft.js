const form = document.querySelector('#draft-form');
if (form) {
  const template = form.elements.template_key;
  function updateFields() {
    document.querySelector('#report-fields').hidden = !template.value;
  }
  template.addEventListener('change', updateFields);
  form.addEventListener('input', () => {
    document.querySelector('#draft-state').textContent = 'Unsaved changes';
  });
  updateFields();
}
