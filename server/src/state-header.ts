// The Government of Karnataka heading of every printed A4 paper of a temple: the seal between ಕರ್ನಾಟಕ and ಸರ್ಕಾರ, and the department's name
// (the department's own wording, Shashi 2026-12-21). Used by the receipt sheets (assets/staff/receipt-a4.css) and the report transaction sheets.
export const stateHeader = '<div class="state-head"><img class="state-logo" src="/temple/logo" alt="" width="80" height="80"><p class="state-name"><b>ಕರ್ನಾಟಕ</b><img src="/staff/art/karnataka-emblem" alt="" width="34" height="34"><b>ಸರ್ಕಾರ</b></p>' +
  '<p class="state-dept">ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p></div>';

// The department's footer of every A4 paper: signatures (the payer's too on a receipt given to a devotee), then the special notice.
export const a4Foot = (payer: boolean) => `<div class="a4-sign">${payer ? '<div><i></i><b>ದಾನಿಗಳ ಸಹಿ</b><br>Signature of the payer</div>' : '<span></span>'}<div><i></i><b>ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಳ ಪರವಾಗಿ</b><br>Executive Officer</div></div>` +
  '<p class="a4-notice"><b>ವಿಶೇಷ ಸೂಚನೆ</b> ದೇವಸ್ಥಾನಕ್ಕೆ ನೀಡುವಂತಹ ನಗದು, ನಾಣ್ಯ ಹಾಗು ಯಾವುದೇ ಇನ್ನಿತರ ವಸ್ತುಗಳನ್ನು ಆಡಳಿತ ಕಚೇರಿಗೆ ನೀಡಿ ಸೂಕ್ತ ರಸೀದಿ ಪಡೆಯತಕ್ಕದು.</p>';
