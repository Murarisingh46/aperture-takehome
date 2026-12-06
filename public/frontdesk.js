const filters = document.querySelector('#filters');
if (filters) {
  const drawer = document.querySelector('#drawer');
  const scroller = document.querySelector('.table-scroll');
  const results = document.querySelector('#results');
  const toast = document.querySelector('#toast');
  const search = filters.elements.q;
  let opener, preserved, timer, toastTimer;

  function reloadQueue(resetPage = true) {
    clearTimeout(timer);
    if (resetPage) filters.elements.page.value = '1';
    htmx.trigger(filters, 'refreshQueue');
  }
  function updateFooter() {
    const {page, size, length, next} = results.querySelector('table').dataset;
    const start = (Number(page) - 1) * Number(size);
    document.querySelector('#range').textContent = Number(length) ? 'Showing ' + (start + 1) + '–' + (start + Number(length)) + ' studies' : '0 studies';
    document.querySelector('#page-label').textContent = 'Page ' + page;
    document.querySelector('#prev').disabled = Number(page) <= 1;
    document.querySelector('#next').disabled = next !== 'true';
    document.querySelectorAll('[data-queue]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.queue === filters.elements.queue.value)));
  }
  function closePanel() {
    drawer.close();
    if (opener?.isConnected) opener.focus({preventScroll:true});
  }
  function notice(text, ref) {
    clearTimeout(toastTimer);
    toast.replaceChildren(document.createTextNode(text));
    if (ref) {
      const find = document.createElement('button');
      find.textContent = 'Find study';
      find.addEventListener('click', () => {
        filters.elements.report.value = '';filters.elements.mode.value = '';
        filters.elements.queue.value = 'all';
        search.value = ref;
        reloadQueue();
        toast.replaceChildren();
      });
      toast.append(find);
    }
    toastTimer = setTimeout(() => toast.replaceChildren(), ref ? 25000 : 6500);
  }
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => reloadQueue(), 180);
  });
  filters.addEventListener('change', event => {
    if (event.target.tagName === 'SELECT') reloadQueue();
  });
  filters.addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(timer);
    filters.elements.page.value='1';
  }, true);
  document.querySelector('#prev').onclick = () => {filters.elements.page.value--; reloadQueue(false);};
  document.querySelector('#next').onclick = () => {filters.elements.page.value++; reloadQueue(false);};
  document.addEventListener('click', event => {
    const el = event.target.closest('button');
    if (el?.hasAttribute('data-close')) closePanel();
    if (el?.dataset.queue) {filters.elements.queue.value = el.dataset.queue;reloadQueue();}
    if (el?.hasAttribute('data-clear')) {
      search.value = '';filters.elements.report.value = '';filters.elements.mode.value = '';filters.elements.queue.value = 'all';reloadQueue();
    }
    if (event.target === drawer && event.clientX < drawer.getBoundingClientRect().left) closePanel();
  });
  drawer.addEventListener('cancel', event => {event.preventDefault();closePanel();});
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !drawer.open && !['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName)) {
      event.preventDefault(); search.focus();
    }
  });
  document.body.addEventListener('htmx:beforeRequest', event => {
    if (event.detail.target.id === 'panel') opener = event.detail.elt;
  });
  document.body.addEventListener('htmx:afterSwap', event => {
    if (event.detail.target.id === 'panel') drawer.showModal();
    if (event.detail.target.id !== 'results') return;
    updateFooter();
    scroller.scrollTop = preserved?.top || 0;
    scroller.scrollLeft = preserved?.left || 0;
    if (preserved) {
      (document.getElementById('open-' + preserved.id) || scroller).focus({preventScroll:true});
      preserved = null;
    }
  });
  document.body.addEventListener('worklistChanged', event => {
    const {kind, id, ref} = event.detail;
    if (kind === 'assign') preserved = {id, top:scroller.scrollTop, left:scroller.scrollLeft};
    closePanel();
    notice(kind === 'assign' ? 'Assignment saved for ' + ref : ref + ' booked.', kind === 'book' ? ref : undefined);
    reloadQueue(false);
  });
  function showFailure(event) {
    const status = event.detail.xhr?.status;
    if (status === 401) return;
    const message = [400,404,409,422].includes(status) ? event.detail.xhr.responseText : 'Could not confirm the request. Check your connection and try again.';
    const error = drawer.open && drawer.querySelector('.panel-error');
    if (error) error.textContent = message; else notice(message);
  }
  document.body.addEventListener('htmx:responseError', showFailure);
  document.body.addEventListener('htmx:sendError', showFailure);
  updateFooter();
}
