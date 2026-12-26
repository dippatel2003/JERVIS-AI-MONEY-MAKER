# JARVIS MONEY AI — Android starter project

આ **source project** છે, APK નથી. APK GitHub Actions દ્વારા build કરી શકાય છે.

## હાલ શું કામ કરે છે
- Android app shell અને Gujarati task prompt.
- OpenAI-compatible Chat Completions API સાથે text request.
- API endpoint, model અને API key ફોન પર locally save થાય છે.
- Foreground notification service foundation.

## હજી શું નથી
- આ autonomous browser agent નથી.
- Websites પર login, forms, task completion, payment અથવા payout પોતે કરતું નથી.
- Background service માત્ર foundation છે; તેમાં job scheduler/agent loop નથી.
- દરેક AI provider માટે અલગ adapter / endpoint compatibility જરૂરી છે.
- આ starter buildમાં API key SharedPreferencesમાં plain local storageમાં રહે છે. Public/shared phone પર ઉપયોગ ન કરવો; production પહેલાં Android Keystore સુરક્ષા ઉમેરવી.

## Phone-only APK build (GitHub)
1. GitHub account ખોલો અને નવું **Private repository** બનાવો.
2. આ ZIPના બધા files repositoryમાં upload કરો (ZIPને extract કરીને files upload કરવાના).
3. GitHubમાં **Actions** tab ખોલો.
4. `Build Android APK` workflow પસંદ કરીને **Run workflow** દબાવો.
5. Build complete થયા પછી workflow runના **Artifacts** વિભાગમાંથી `jarvis-money-ai-debug-apk` download કરો.
6. ZIP extract કરીને `app-debug.apk` Android ફોનમાં install કરો. Android પૂછે તો આ browser/file manager માટે “Install unknown apps” મંજૂરી આપો.

## AI connection
App હાલમાં OpenAI-compatible endpoint લે છે. Providerની official API URL, model અને API key જરૂરી છે. API key કોઈને મોકલશો નહીં અને ChatGPT subscriptionથી API usage આપમેળે મળતું નથી; API billing અલગ હોઈ શકે છે.

## સુરક્ષા
OTP, password, KYC, bank/UPI, payment, withdrawal, legal acceptance અને final submit તમે જાતે જ કરો. Fake reviews, CAPTCHA bypass, platform rulesનો ભંગ અથવા ખોટા accounts માટે તેનો ઉપયોગ ન કરવો.
