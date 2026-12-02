/* Entry point. */
window.APP.boot().catch(function (e) {
  console.error(e);
  var r = document.getElementById('root');
  r.textContent = 'The application could not start: ' + (e && e.message ? e.message : e) + '. Your stored data has not been changed.';
});
