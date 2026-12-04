// Pilot settings for emergency-light-queue.html (no login, results go to the review queue).
// GAS_URL must be the DEDICATED queue deployment created by anin.nak (not AKfycby6, not the Mahidol bridge).
// While it is empty the page refuses to send anything (fails closed).
window.EMERGENCY_LIGHT_QUEUE_CONFIG=Object.freeze({
 GAS_URL:'https://script.google.com/macros/s/AKfycbz3J0JBkI6J5tvUiqSLbE_JokHeTVD7bEMDa6_JOpif45qr7esUFPSOnYcUVeqQa8vWaA/exec',
 DEPTS:Object.freeze(["traffic","mlc","sitthakarn","siriwittaya","salaya","substation","wastewater"])
});
