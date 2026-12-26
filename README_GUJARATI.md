# JARVIS MONEY AI — Android AI Assistant

આ repositoryમાં Android app અને Gemini આધારિત backend છે.

## હાલના buildમાં
- Gujarati/English text task input
- Gujarati voice-to-text input (Android speech recognition)
- AI જવાબને અવાજમાં વાંચવાની સુવિધા (ફોનના TTS engine પર આધારિત)
- છેલ્લા 12 સંદેશાનો conversational context local historyમાં
- Web search button: query Google Searchમાં ખોલે છે
- Gemini backend endpoint: /task

## Build / Install
GitHub Actionsમાં **Build JARVIS MONEY AI APK** workflow સફળ થયા પછી Artifactsમાંથી APK ZIP મેળવો, extract કરો અને Androidમાં app-debug.apk install કરો.

## મહત્વની મર્યાદા
આ આવૃત્તિ AI chat + voice + browser search helper છે; સંપૂર્ણ autonomous agent નથી. તે પોતે websiteમાં login, form submit, payment, trading અથવા message send કરતું નથી. આવા નિર્ણાયક પગલાં માટે userની સ્પષ્ટ મંજૂરી અને અલગ, સુરક્ષિત integration જરૂરી છે.

## સુરક્ષા
API key ફક્ત Renderના environment variablesમાં રાખો. તેને source code અથવા chatમાં ક્યારેય મૂકશો નહીં.