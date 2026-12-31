const button = document.querySelector('#allow');
const status = document.querySelector('#status');
button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true});
    stream.getTracks().forEach(track => track.stop());
    window.close();
  } catch (error) {
    status.textContent = error.name === 'NotFoundError'
      ? 'No microphone found. Connect one and try again.'
      : 'Microphone access was not granted. Check your browser settings and try again.';
    button.disabled = false;
  }
});
