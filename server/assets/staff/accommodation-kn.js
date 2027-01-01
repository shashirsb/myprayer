// Kannada for the Accommodation staff screens (Phase 5 round 2). A switch at the top of every accommodation page flips the words on the page
// between English and Kannada; the choice is remembered on this device. Words not listed stay in English (names, numbers, amounts, dates).
// Match is by whole text first, then by listed phrases inside longer sentences (longest first).
const KN = {
  'Front desk': 'ಸ್ವಾಗತ ಕೌಂಟರ್', 'Rooms and prices': 'ಕೊಠಡಿಗಳು ಮತ್ತು ದರಗಳು', 'Online rooms and rules': 'ಆನ್‌ಲೈನ್ ಕೊಠಡಿಗಳು ಮತ್ತು ನಿಯಮಗಳು', 'Closures': 'ಮುಚ್ಚುವಿಕೆ', 'Today': 'ಇಂದು',
  'Housekeeping': 'ಸ್ವಚ್ಛತಾ ಕೆಲಸ', '+ Book a room': '+ ಕೊಠಡಿ ಕಾಯ್ದಿರಿಸಿ', 'Book a room': 'ಕೊಠಡಿ ಕಾಯ್ದಿರಿಸಿ', 'Today at the guest houses': 'ಇಂದು ಅತಿಥಿ ಗೃಹಗಳಲ್ಲಿ',
  'Accommodation across your temples': 'ನಿಮ್ಮ ದೇವಾಲಯಗಳಾದ್ಯಂತ ವಸತಿ', 'Accommodation changes waiting for you': 'ನಿಮ್ಮ ನಿರ್ಧಾರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿರುವ ವಸತಿ ಬದಲಾವಣೆಗಳು',
  'Accommodation is not open for this temple yet.': 'ಈ ದೇವಾಲಯಕ್ಕೆ ವಸತಿ ಇನ್ನೂ ತೆರೆದಿಲ್ಲ.', 'Add guest house': 'ಅತಿಥಿ ಗೃಹ ಸೇರಿಸಿ', 'Add kind of room': 'ಕೊಠಡಿ ಪ್ರಕಾರ ಸೇರಿಸಿ', 'Add rooms': 'ಕೊಠಡಿಗಳನ್ನು ಸೇರಿಸಿ',
  'Air conditioning': 'ಹವಾನಿಯಂತ್ರಣ', 'Approved free and concession stays, ready to book': 'ಅನುಮೋದಿತ ಉಚಿತ ಮತ್ತು ರಿಯಾಯಿತಿ ವಾಸ್ತವ್ಯಗಳು, ಕಾಯ್ದಿರಿಸಲು ಸಿದ್ಧ', 'Arriving today': 'ಇಂದು ಬರುವವರು',
  'Ask for approval': 'ಅನುಮೋದನೆಗೆ ಕೇಳಿ', 'Ask to close': 'ಮುಚ್ಚಲು ಕೇಳಿ', 'Ask to hold rooms': 'ಕೊಠಡಿಗಳನ್ನು ತಡೆಹಿಡಿಯಲು ಕೇಳಿ', 'Ask to open again': 'ಮತ್ತೆ ತೆರೆಯಲು ಕೇಳಿ', 'Ask to open online': 'ಆನ್‌ಲೈನ್ ತೆರೆಯಲು ಕೇಳಿ',
  'Ask to stop online': 'ಆನ್‌ಲೈನ್ ನಿಲ್ಲಿಸಲು ಕೇಳಿ', 'Back for the next guest': 'ಮುಂದಿನ ಅತಿಥಿಗೆ ಮತ್ತೆ ಸಿದ್ಧ', 'Being cleaned': 'ಸ್ವಚ್ಛಗೊಳಿಸಲಾಗುತ್ತಿದೆ', 'Book this stay': 'ಈ ವಾಸ್ತವ್ಯವನ್ನು ಕಾಯ್ದಿರಿಸಿ',
  'Booked, arrives today': 'ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ, ಇಂದು ಬರುತ್ತಾರೆ', 'Bookings are made by the front desk.': 'ಕಾಯ್ದಿರಿಸುವಿಕೆಯನ್ನು ಸ್ವಾಗತ ಕೌಂಟರ್ ಮಾಡುತ್ತದೆ.', 'Cancel booking': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ ರದ್ದುಮಾಡಿ',
  'Cancel for the temple': 'ದೇವಾಲಯದ ಪರವಾಗಿ ರದ್ದುಮಾಡಿ', 'Cancellation rules': 'ರದ್ದತಿ ನಿಯಮಗಳು', 'Cancelled before the arrival day': 'ಬರುವ ದಿನಕ್ಕೂ ಮೊದಲು ರದ್ದು', 'Cancelled on the arrival day': 'ಬರುವ ದಿನದಂದು ರದ್ದು',
  'Change the number of rooms': 'ಕೊಠಡಿಗಳ ಸಂಖ್ಯೆ ಬದಲಿಸಿ', 'Check in': 'ಒಳಬರುವಿಕೆ (ಚೆಕ್ ಇನ್)', 'Check in from': 'ಒಳಬರುವ ಸಮಯ', 'Check out': 'ಹೊರಹೋಗುವಿಕೆ (ಚೆಕ್ ಔಟ್)', 'Check out by': 'ಹೊರಹೋಗುವ ಸಮಯ',
  'Check out now (leaving early)': 'ಈಗ ಹೊರಹೋಗಿ (ಬೇಗ ಹೊರಡುತ್ತಿದ್ದಾರೆ)', 'Checked in': 'ಒಳಬಂದಿದ್ದಾರೆ', 'Checked out': 'ಹೊರಹೋಗಿದ್ದಾರೆ', 'Checked, put it back': 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ, ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸಿ',
  'Cleaned, check it': 'ಸ್ವಚ್ಛಗೊಂಡಿದೆ, ಪರಿಶೀಲಿಸಿ', 'Cleaning asked': 'ಸ್ವಚ್ಛತೆ ಕೇಳಲಾಗಿದೆ', 'Cleaning gap (minutes)': 'ಸ್ವಚ್ಛತೆಗೆ ಅಂತರ (ನಿಮಿಷ)', 'Click a room to open its booking or its cleaning.': 'ಕೊಠಡಿಯ ಕಾಯ್ದಿರಿಸುವಿಕೆ ಅಥವಾ ಸ್ವಚ್ಛತೆ ನೋಡಲು ಕೊಠಡಿಯ ಮೇಲೆ ಒತ್ತಿ.',
  'Close a guest house': 'ಅತಿಥಿ ಗೃಹ ಮುಚ್ಚಿ', 'Closed from': 'ಇಂದಿನಿಂದ ಮುಚ್ಚಲಾಗಿದೆ', 'Collected this month': 'ಈ ತಿಂಗಳು ಸಂಗ್ರಹ', 'Collected today': 'ಇಂದು ಸಂಗ್ರಹ', 'Counter only': 'ಕೌಂಟರ್‌ನಲ್ಲಿ ಮಾತ್ರ',
  'Do guests pay?': 'ಅತಿಥಿಗಳು ಹಣ ಪಾವತಿಸುತ್ತಾರೆಯೇ?', 'During the stay': 'ವಾಸ್ತವ್ಯದ ಸಮಯದಲ್ಲಿ', 'Earlier decisions': 'ಹಿಂದಿನ ನಿರ್ಧಾರಗಳು', 'Easy for wheelchairs and the elderly': 'ಗಾಲಿಕುರ್ಚಿ ಮತ್ತು ಹಿರಿಯರಿಗೆ ಸುಲಭ',
  'End the stay': 'ವಾಸ್ತವ್ಯ ಕೊನೆಗೊಳಿಸಿ', 'Fixed: check in and out at set times': 'ನಿಗದಿತ: ನಿಗದಿತ ಸಮಯದಲ್ಲಿ ಒಳಬರುವಿಕೆ ಮತ್ತು ಹೊರಹೋಗುವಿಕೆ', 'Rolling: 24 hours from check in': 'ಚಲನಶೀಲ: ಒಳಬಂದ ಸಮಯದಿಂದ 24 ಗಂಟೆ',
  'How a day is counted': 'ದಿನವನ್ನು ಹೇಗೆ ಲೆಕ್ಕಿಸಲಾಗುತ್ತದೆ', 'Free and concession stays': 'ಉಚಿತ ಮತ್ತು ರಿಯಾಯಿತಿ ವಾಸ್ತವ್ಯಗಳು', 'Free and concession stays this month': 'ಈ ತಿಂಗಳು ಉಚಿತ ಮತ್ತು ರಿಯಾಯಿತಿ ವಾಸ್ತವ್ಯಗಳು',
  'Full refund': 'ಪೂರ್ಣ ಮರುಪಾವತಿ', 'No refund': 'ಮರುಪಾವತಿ ಇಲ್ಲ', 'Guest does not come': 'ಅತಿಥಿ ಬರುವುದಿಲ್ಲ', 'Guest house': 'ಅತಿಥಿ ಗೃಹ', 'Guest leaves early': 'ಅತಿಥಿ ಬೇಗ ಹೊರಡುತ್ತಾರೆ',
  'Guest leaves room': 'ಅತಿಥಿ ಬಿಡುವ ಕೊಠಡಿ', 'Guest moves to room': 'ಅತಿಥಿ ಹೋಗುವ ಕೊಠಡಿ', 'Guest name': 'ಅತಿಥಿಯ ಹೆಸರು', 'Guest name (as on their ID)': 'ಅತಿಥಿಯ ಹೆಸರು (ಗುರುತಿನ ಚೀಟಿಯಲ್ಲಿರುವಂತೆ)', 'Guest phone': 'ಅತಿಥಿಯ ಫೋನ್',
  'Guest staying': 'ಅತಿಥಿ ಉಳಿದಿದ್ದಾರೆ', 'Guests in each room': 'ಪ್ರತಿ ಕೊಠಡಿಯಲ್ಲಿ ಅತಿಥಿಗಳು', 'Hold rooms back for a festival or repairs': 'ಹಬ್ಬ ಅಥವಾ ದುರಸ್ತಿಗಾಗಿ ಕೊಠಡಿಗಳನ್ನು ತಡೆಹಿಡಿಯಿರಿ', 'How many rooms': 'ಎಷ್ಟು ಕೊಠಡಿಗಳು',
  'How many rooms (or beds)': 'ಎಷ್ಟು ಕೊಠಡಿಗಳು (ಅಥವಾ ಹಾಸಿಗೆಗಳು)', 'How many rooms or beds': 'ಎಷ್ಟು ಕೊಠಡಿಗಳು ಅಥವಾ ಹಾಸಿಗೆಗಳು', 'It shows as Ready on the front desk.': 'ಸ್ವಾಗತ ಕೌಂಟರ್‌ನಲ್ಲಿ ಸಿದ್ಧ ಎಂದು ತೋರಿಸುತ್ತದೆ.',
  'Kind of room': 'ಕೊಠಡಿಯ ಪ್ರಕಾರ', 'Kinds of room': 'ಕೊಠಡಿ ಪ್ರಕಾರಗಳು', 'Leaves today.': 'ಇಂದು ಹೊರಡುತ್ತಾರೆ.', 'Leaving today': 'ಇಂದು ಹೊರಡುವವರು', 'Look at the room, then put it back for the next guest': 'ಕೊಠಡಿಯನ್ನು ನೋಡಿ, ನಂತರ ಮುಂದಿನ ಅತಿಥಿಗೆ ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸಿ',
  'Mark done': 'ಮುಗಿದಿದೆ ಎಂದು ಗುರುತಿಸಿ', 'Marked as a no-show': 'ಬರಲಿಲ್ಲ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ', 'Mobile number': 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', 'Most nights': 'ಗರಿಷ್ಠ ರಾತ್ರಿಗಳು', 'Most value (rupees)': 'ಗರಿಷ್ಠ ಮೌಲ್ಯ (ರೂಪಾಯಿ)',
  'Move the guest': 'ಅತಿಥಿಯನ್ನು ಸ್ಥಳಾಂತರಿಸಿ', 'Move this stay': 'ಈ ವಾಸ್ತವ್ಯ ಸ್ಥಳಾಂತರಿಸಿ', 'Move to': 'ಇಲ್ಲಿಗೆ ಸ್ಥಳಾಂತರಿಸಿ', 'Needs attention': 'ಗಮನ ಬೇಕಾದವು', 'Needs cleaning': 'ಸ್ವಚ್ಛತೆ ಬೇಕು', 'New check-out date': 'ಹೊಸ ಹೊರಹೋಗುವ ದಿನಾಂಕ',
  'Nightly prices': 'ರಾತ್ರಿ ದರಗಳು', 'No approved price': 'ಅನುಮೋದಿತ ದರ ಇಲ್ಲ', 'No guests are staying tonight.': 'ಇಂದು ರಾತ್ರಿ ಯಾವ ಅತಿಥಿಯೂ ಇಲ್ಲ.', 'No more arrivals today.': 'ಇಂದು ಇನ್ನು ಬರುವವರಿಲ್ಲ.', 'No price yet': 'ಇನ್ನೂ ದರ ಇಲ್ಲ',
  'No rooms are set up yet': 'ಇನ್ನೂ ಕೊಠಡಿಗಳನ್ನು ಸಿದ್ಧಪಡಿಸಿಲ್ಲ', 'No rooms are set up yet.': 'ಇನ್ನೂ ಕೊಠಡಿಗಳನ್ನು ಸಿದ್ಧಪಡಿಸಿಲ್ಲ.', 'Nobody else leaves today.': 'ಇಂದು ಇನ್ನು ಯಾರೂ ಹೊರಡುವುದಿಲ್ಲ.', 'Nobody sent yet': 'ಇನ್ನೂ ಯಾರನ್ನೂ ಕಳುಹಿಸಿಲ್ಲ',
  'Not bookable': 'ಕಾಯ್ದಿರಿಸಲಾಗುವುದಿಲ್ಲ', 'Not needed any more': 'ಇನ್ನು ಅಗತ್ಯವಿಲ್ಲ', 'Not needed for cash.': 'ನಗದಿಗೆ ಬೇಡ.', 'Not said': 'ಹೇಳಿಲ್ಲ', 'Nothing is refundable': 'ಯಾವುದೂ ಮರುಪಾವತಿಯಾಗುವುದಿಲ್ಲ', 'Nothing needs attention.': 'ಯಾವುದಕ್ಕೂ ಗಮನ ಬೇಕಿಲ್ಲ.',
  'On a sanitation hold': 'ಸ್ವಚ್ಛತಾ ತಡೆಯಲ್ಲಿದೆ', 'Online (guest pays through the test payment provider)': 'ಆನ್‌ಲೈನ್ (ಅತಿಥಿ ಪರೀಕ್ಷಾ ಪಾವತಿ ಸೇವೆಯ ಮೂಲಕ ಪಾವತಿಸುತ್ತಾರೆ)', 'Open again': 'ಮತ್ತೆ ತೆರೆಯಿರಿ', 'Open again for online booking': 'ಆನ್‌ಲೈನ್ ಕಾಯ್ದಿರಿಸುವಿಕೆಗೆ ಮತ್ತೆ ತೆರೆಯಿರಿ',
  'Open again on': 'ಮತ್ತೆ ತೆರೆಯುವ ದಿನ', 'Open booking': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ ತೆರೆಯಿರಿ', 'Open for online booking': 'ಆನ್‌ಲೈನ್ ಕಾಯ್ದಿರಿಸುವಿಕೆಗೆ ತೆರೆಯಿರಿ', 'Open online': 'ಆನ್‌ಲೈನ್ ತೆರೆದಿದೆ', 'Out of use': 'ಬಳಕೆಯಲ್ಲಿಲ್ಲ',
  'Overdue departures': 'ತಡವಾದ ನಿರ್ಗಮನಗಳು', 'Owed back to guests this month': 'ಈ ತಿಂಗಳು ಅತಿಥಿಗಳಿಗೆ ಮರುಪಾವತಿಸಬೇಕಾದದ್ದು', 'Paid by': 'ಪಾವತಿಸಿದ ವಿಧಾನ', 'Pause at once': 'ತಕ್ಷಣ ನಿಲ್ಲಿಸಿ', 'Paused by the Executive Officer': 'ಕಾರ್ಯನಿರ್ವಾಹಕ ಅಧಿಕಾರಿ ನಿಲ್ಲಿಸಿದ್ದಾರೆ',
  'Payment did not arrive': 'ಪಾವತಿ ಬರಲಿಲ್ಲ', 'Price per room per night (₹)': 'ಪ್ರತಿ ಕೊಠಡಿ ಪ್ರತಿ ರಾತ್ರಿ ದರ (₹)', 'Price waiting for approval': 'ದರ ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Put it back': 'ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸಿ', 'Reason (for example closure or repair)': 'ಕಾರಣ (ಉದಾ. ಮುಚ್ಚುವಿಕೆ ಅಥವಾ ದುರಸ್ತಿ)',
  'Repair is done': 'ದುರಸ್ತಿ ಮುಗಿದಿದೆ', 'Rolling:': 'ಚಲನಶೀಲ:', 'Room cleaned': 'ಕೊಠಡಿ ಸ್ವಚ್ಛಗೊಂಡಿದೆ', 'Room is clean: put it back': 'ಕೊಠಡಿ ಸ್ವಚ್ಛವಾಗಿದೆ: ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸಿ', 'Room numbers': 'ಕೊಠಡಿ ಸಂಖ್ಯೆಗಳು',
  'Room numbers, separated by commas': 'ಕೊಠಡಿ ಸಂಖ್ಯೆಗಳು, ಅಲ್ಪವಿರಾಮದಿಂದ ಬೇರ್ಪಡಿಸಿ', 'Rooms are set up by someone else': 'ಕೊಠಡಿಗಳನ್ನು ಬೇರೊಬ್ಬರು ಸಿದ್ಧಪಡಿಸುತ್ತಾರೆ', 'Rooms right now': 'ಈಗ ಕೊಠಡಿಗಳು', 'Rooms tonight (booked or staying)': 'ಇಂದು ರಾತ್ರಿ ಕೊಠಡಿಗಳು (ಕಾಯ್ದಿರಿಸಿದ ಅಥವಾ ಉಳಿದಿರುವ)',
  'Save ID': 'ಗುರುತಿನ ಚೀಟಿ ಉಳಿಸಿ', 'Save change': 'ಬದಲಾವಣೆ ಉಳಿಸಿ', 'Send back to clean again': 'ಮತ್ತೆ ಸ್ವಚ್ಛಗೊಳಿಸಲು ಕಳುಹಿಸಿ', 'Send cleaner': 'ಸ್ವಚ್ಛತಾ ಸಿಬ್ಬಂದಿಯನ್ನು ಕಳುಹಿಸಿ', 'Send for repair': 'ದುರಸ್ತಿಗೆ ಕಳುಹಿಸಿ',
  'Send price for approval': 'ದರವನ್ನು ಅನುಮೋದನೆಗೆ ಕಳುಹಿಸಿ', 'Send to cleaning': 'ಸ್ವಚ್ಛತೆಗೆ ಕಳುಹಿಸಿ', 'Sent to cleaning': 'ಸ್ವಚ್ಛತೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ', 'Set up rooms and prices': 'ಕೊಠಡಿಗಳು ಮತ್ತು ದರಗಳನ್ನು ಸಿದ್ಧಪಡಿಸಿ', 'Sold by': 'ಮಾರಾಟದ ವಿಧಾನ',
  'Sold by the bed': 'ಹಾಸಿಗೆಯ ಲೆಕ್ಕದಲ್ಲಿ ಮಾರಾಟ', 'Starts on': 'ಪ್ರಾರಂಭ ದಿನ', 'Stay longer': 'ವಾಸ್ತವ್ಯ ವಿಸ್ತರಿಸಿ', 'Staying tonight': 'ಇಂದು ರಾತ್ರಿ ಉಳಿಯುವವರು', 'Stop online booking': 'ಆನ್‌ಲೈನ್ ಕಾಯ್ದಿರಿಸುವಿಕೆ ನಿಲ್ಲಿಸಿ',
  'Switch and set up rooms': 'ಬದಲಿಸಿ ಮತ್ತು ಕೊಠಡಿಗಳನ್ನು ಸಿದ್ಧಪಡಿಸಿ', 'Tell affected guests (simulated SMS)': 'ಬಾಧಿತ ಅತಿಥಿಗಳಿಗೆ ತಿಳಿಸಿ (ಅನುಕರಣ ಎಸ್ಎಂಎಸ್)', 'Temple cancels before check-in: full refund': 'ಒಳಬರುವ ಮೊದಲು ದೇವಾಲಯ ರದ್ದುಮಾಡಿದರೆ: ಪೂರ್ಣ ಮರುಪಾವತಿ',
  'Temple ends a stay early: unused nights refunded': 'ದೇವಾಲಯ ವಾಸ್ತವ್ಯವನ್ನು ಬೇಗ ಕೊನೆಗೊಳಿಸಿದರೆ: ಉಪಯೋಗಿಸದ ರಾತ್ರಿಗಳ ಮರುಪಾವತಿ', 'The front desk checks the guest in.': 'ಸ್ವಾಗತ ಕೌಂಟರ್ ಅತಿಥಿಯನ್ನು ಒಳಬರಿಸಿಕೊಳ್ಳುತ್ತದೆ.', 'The room': 'ಕೊಠಡಿ',
  'The room goes to cleaning.': 'ಕೊಠಡಿ ಸ್ವಚ್ಛತೆಗೆ ಹೋಗುತ್ತದೆ.', 'The rooms: clean, check, put back': 'ಕೊಠಡಿಗಳು: ಸ್ವಚ್ಛ, ಪರಿಶೀಲನೆ, ಮತ್ತೆ ಲಭ್ಯ', 'The supervisor puts it back.': 'ಮೇಲ್ವಿಚಾರಕರು ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸುತ್ತಾರೆ.', 'Then put it back': 'ನಂತರ ಮತ್ತೆ ಲಭ್ಯಗೊಳಿಸಿ',
  'Turn down': 'ತಿರಸ್ಕರಿಸಿ', 'Turned down': 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'UPI or card reference (not for cash)': 'ಯುಪಿಐ ಅಥವಾ ಕಾರ್ಡ್ ಸಂಖ್ಯೆ (ನಗದಿಗೆ ಬೇಡ)', 'Until (this day not included)': 'ವರೆಗೆ (ಈ ದಿನ ಸೇರಿಲ್ಲ)', 'Unused nights refunded': 'ಉಪಯೋಗಿಸದ ರಾತ್ರಿಗಳ ಮರುಪಾವತಿ',
  'Used for a booking': 'ಕಾಯ್ದಿರಿಸುವಿಕೆಗೆ ಬಳಸಲಾಗಿದೆ', 'Waiting for a decision': 'ನಿರ್ಧಾರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Waiting for approval': 'ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Waiting for online payment': 'ಆನ್‌ಲೈನ್ ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Waiting for payment': 'ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ',
  'Waiting for the District Commissioner': 'ಜಿಲ್ಲಾಧಿಕಾರಿಯವರಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Waiting for the Executive Officer': 'ಕಾರ್ಯನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Waiting': 'ಕಾಯುತ್ತಿದೆ', 'What is in the room': 'ಕೊಠಡಿಯಲ್ಲಿ ಏನಿದೆ', 'What is wrong': 'ಏನು ತೊಂದರೆ',
  'What must be redone': 'ಯಾವುದನ್ನು ಮತ್ತೆ ಮಾಡಬೇಕು', 'What you saw': 'ನೀವು ಏನು ಕಂಡಿರಿ', 'Where it is': 'ಇದು ಎಲ್ಲಿದೆ', 'Which rooms devotees can book online': 'ಭಕ್ತರು ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಯಾವ ಕೊಠಡಿಗಳನ್ನು ಕಾಯ್ದಿರಿಸಬಹುದು',
  'Who approves a hold': 'ತಡೆಹಿಡಿಯುವುದನ್ನು ಯಾರು ಅನುಮೋದಿಸುತ್ತಾರೆ', 'Who approves prices': 'ದರಗಳನ್ನು ಯಾರು ಅನುಮೋದಿಸುತ್ತಾರೆ', 'Who benefits and why': 'ಯಾರಿಗೆ ಪ್ರಯೋಜನ ಮತ್ತು ಏಕೆ', 'Who cleans it': 'ಯಾರು ಸ್ವಚ್ಛಗೊಳಿಸುತ್ತಾರೆ',
  'Who sets up the rooms': 'ಕೊಠಡಿಗಳನ್ನು ಯಾರು ಸಿದ್ಧಪಡಿಸುತ್ತಾರೆ', 'Why open again': 'ಮತ್ತೆ ತೆರೆಯಲು ಕಾರಣ', 'Why open it again': 'ಮತ್ತೆ ತೆರೆಯಲು ಕಾರಣ', 'Why open it online': 'ಆನ್‌ಲೈನ್ ತೆರೆಯಲು ಕಾರಣ', 'Why pause it now': 'ಈಗ ನಿಲ್ಲಿಸಲು ಕಾರಣ',
  'Why stop online booking': 'ಆನ್‌ಲೈನ್ ಕಾಯ್ದಿರಿಸುವಿಕೆ ನಿಲ್ಲಿಸಲು ಕಾರಣ', 'Why this price': 'ಈ ದರ ಏಕೆ', 'Why you approve': 'ನೀವು ಏಕೆ ಅನುಮೋದಿಸುತ್ತೀರಿ', 'Why you turn it down': 'ನೀವು ಏಕೆ ತಿರಸ್ಕರಿಸುತ್ತೀರಿ', 'Why': 'ಕಾರಣ', 'Withdraw this ask': 'ಈ ಕೋರಿಕೆ ಹಿಂತೆಗೆದುಕೊಳ್ಳಿ',
  'Yes, a nightly price': 'ಹೌದು, ರಾತ್ರಿ ದರ', 'Approve': 'ಅನುಮೋದಿಸಿ', 'Approved': 'ಅನುಮೋದಿಸಲಾಗಿದೆ', 'Reopened': 'ಮತ್ತೆ ತೆರೆಯಲಾಗಿದೆ', 'Closed': 'ಮುಚ್ಚಲಾಗಿದೆ', 'Withdrawn': 'ಹಿಂತೆಗೆದುಕೊಳ್ಳಲಾಗಿದೆ', 'Replaced': 'ಬದಲಾಯಿಸಲಾಗಿದೆ',
  'Rooms': 'ಕೊಠಡಿಗಳು', 'Money': 'ಹಣ', 'Waiting for payment ': 'ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ ', 'Nothing is waiting.': 'ಯಾವುದೂ ಕಾಯುತ್ತಿಲ್ಲ.', 'Tell affected guests': 'ಬಾಧಿತ ಅತಿಥಿಗಳಿಗೆ ತಿಳಿಸಿ', 'Told': 'ತಿಳಿಸಲಾಗಿದೆ',
  'Move this stay ': 'ಈ ವಾಸ್ತವ್ಯ ಸ್ಥಳಾಂತರಿಸಿ', 'No guest house is closed or waiting to close.': 'ಯಾವ ಅತಿಥಿ ಗೃಹವೂ ಮುಚ್ಚಿಲ್ಲ ಅಥವಾ ಮುಚ್ಚಲು ಕಾಯುತ್ತಿಲ್ಲ.', 'No stay is affected now.': 'ಈಗ ಯಾವ ವಾಸ್ತವ್ಯಕ್ಕೂ ತೊಂದರೆಯಿಲ್ಲ.',
  'Open': 'ತೆರೆಯಿರಿ', 'Cancel': 'ರದ್ದುಮಾಡಿ', 'Save': 'ಉಳಿಸಿ', 'Back': 'ಹಿಂದೆ', 'Close': 'ಮುಚ್ಚಿ', 'Rooms of this kind': 'ಈ ಪ್ರಕಾರದ ಕೊಠಡಿಗಳು', 'Ready': 'ಸಿದ್ಧ', 'Occupied': 'ಉಪಯೋಗದಲ್ಲಿದೆ', 'Reason': 'ಕಾರಣ',
  'Name': 'ಹೆಸರು', 'Guests': 'ಅತಿಥಿಗಳು', 'Nights': 'ರಾತ್ರಿಗಳು', 'Total': 'ಒಟ್ಟು', 'Status': 'ಸ್ಥಿತಿ', 'Booking': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ', 'Refund': 'ಮರುಪಾವತಿ', 'Rooms and beds': 'ಕೊಠಡಿಗಳು ಮತ್ತು ಹಾಸಿಗೆಗಳು',
  'ಕನ್ನಡ': 'ಕನ್ನಡ',
};
const PATTERNS = [
  [/^(\d+) stay\(s\) still affected · refunds if all are cancelled (.+) · (\d+) guest\(s\) told$/, (m) => `${m[1]} ವಾಸ್ತವ್ಯಗಳಿಗೆ ಇನ್ನೂ ತೊಂದರೆ · ಎಲ್ಲವನ್ನೂ ರದ್ದುಮಾಡಿದರೆ ಮರುಪಾವತಿ ${m[2]} · ${m[3]} ಅತಿಥಿಗಳಿಗೆ ತಿಳಿಸಲಾಗಿದೆ`],
  [/^Cancel and refund (.+)$/, (m) => `ರದ್ದುಮಾಡಿ ಮತ್ತು ${m[1]} ಮರುಪಾವತಿಸಿ`],
  [/^End the stay \(refund (.+)\)$/, (m) => `ವಾಸ್ತವ್ಯ ಕೊನೆಗೊಳಿಸಿ (ಮರುಪಾವತಿ ${m[1]})`],
  [/^Waiting: (.+)$/, (m) => `ಕಾಯುತ್ತಿದೆ: ${m[1]}`], [/^Closed: (.+)$/, (m) => `ಮುಚ್ಚಲಾಗಿದೆ: ${m[1]}`],
  [/^(\d+) of (\d+) \((\d+)%\)$/, (m) => `${m[2]} ರಲ್ಲಿ ${m[1]} (${m[3]}%)`],
  [/^Room (\S+) (?:has )?needs cleaning$/, (m) => `ಕೊಠಡಿ ${m[1]} ಸ್ವಚ್ಛತೆ ಬೇಕು`],
];
const LANG_KEY = 'mytemple-staff-lang';
const entries = Object.entries(KN).sort((a, b) => b[0].length - a[0].length);
const original = new WeakMap();
function translate(text) {
  const t = text.trim();
  if (!t) return text;
  if (KN[t]) return text.replace(t, KN[t]);
  for (const [re, fn] of PATTERNS) { const m = t.match(re); if (m) return text.replace(t, fn(m)); }
  let out = text;
  for (const [en, kn] of entries) if (en.length >= 8 && out.includes(en)) out = out.split(en).join(kn);
  return out;
}
function apply(kn) {
  const root = document.querySelector('.acc-page') ?? document.querySelector('main#main');
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  for (const n of nodes) {
    if (['SCRIPT', 'STYLE'].includes(n.parentElement?.tagName)) continue;
    if (!original.has(n)) original.set(n, n.nodeValue);
    n.nodeValue = kn ? translate(original.get(n)) : original.get(n);
  }
  for (const el of root.querySelectorAll('[placeholder],[aria-label],[title],input[type=submit],input[type=button]')) {
    for (const attr of ['placeholder', 'aria-label', 'title']) {
      if (!el.hasAttribute(attr)) continue;
      const key = 'data-_en_' + attr;   // an attribute, not dataset[...]: a dashed name such as aria-label cannot be set through dataset (it threw on the booking page)
      if (!el.hasAttribute(key)) el.setAttribute(key, el.getAttribute(attr));
      el.setAttribute(attr, kn ? translate(el.getAttribute(key)) : el.getAttribute(key));
    }
  }
  document.documentElement.lang = kn ? 'kn' : 'en';
  const button = document.querySelector('[data-staff-lang]');
  if (button) { button.textContent = kn ? 'English' : 'ಕನ್ನಡ'; button.setAttribute('aria-pressed', kn ? 'true' : 'false'); }
}
function init() {
  const root = document.querySelector('.acc-page');
  if (!root || document.querySelector('[data-staff-lang]')) return;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'btn btn-secondary'; button.setAttribute('data-staff-lang', ''); button.textContent = 'ಕನ್ನಡ';
  const bar = document.createElement('div'); bar.className = 'acc-lang'; bar.appendChild(button); root.prepend(bar);
  const want = new URLSearchParams(location.search).get('lang') === 'kn' || localStorage.getItem(LANG_KEY) === 'kn';
  button.addEventListener('click', () => { const next = document.documentElement.lang !== 'kn'; localStorage.setItem(LANG_KEY, next ? 'kn' : 'en'); apply(next); });
  apply(want);
  // The page refreshes in place after a form is saved: translate again.
  document.addEventListener('myp:main-updated', () => { const again = document.documentElement.lang === 'kn'; init(); apply(again); });
}
init();
