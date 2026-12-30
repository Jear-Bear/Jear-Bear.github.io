// moved.js — /sponsorships/manage/ is /desk/ now. Keeps the tab you were going to (#/bot, #/review…).
location.replace(new URL('../../desk/', location.href).href + location.hash);
