const status = document.getElementById('status')
document.getElementById('grant').onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true})
    stream.getTracks().forEach(track => track.stop())
    status.textContent = 'Microphone available. Return to the tab you want to capture.'
  } catch(error) {
    status.textContent = error.message
  }
}