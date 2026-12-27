import { md5 } from 'https://cdn.jsdelivr.net/npm/js-md5@0.8.3/+esm'
function speak(word) {
    let fileHash = md5(word);
    // 1. Construct the path to the voice file
    // Assumes /voices directory of your web server contains the voices
    const audioPath = `/voices/${fileHash}.mp3`;

    // 2. Create a new Audio object and play it
    const audio = new Audio(audioPath);
    audio.play().catch(e => {
        if(e.code == 9) {
            speakWithBrowserVoice(word)
        } else if (e.name === 'NotAllowedError') {
            console.log("user didn't interact with page")
        } else {
            console.error(`failed to play = ${word}`)
            console.error(e)
        }
    });
        
}

function speakWithBrowserVoice(text) {
    if (!('speechSynthesis' in window)) return;
    
    console.warn("Fatal! using browser fallback")
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 0.95;

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
}

// wait for the browser to allow audio playback
const EVENTS = ['click', 'touchstart', 'keydown'];

function onFirstInteraction() {
    for (const event of EVENTS) {
        document.removeEventListener(event, onFirstInteraction);
    }
    const currentScript = document.getElementById('script');
    const text = currentScript.dataset.speak;
    if (text) {
        speak(text);
    }  
}

// if browser already allows audio playback
if (navigator.userActivation.hasBeenActive == true) {
    onFirstInteraction()
} else {
    for (const event of EVENTS) {
        document.addEventListener(event, onFirstInteraction, { once: true });
    }
}



window.speak = speak;

