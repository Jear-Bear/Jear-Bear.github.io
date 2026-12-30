// api.js — everything /link/ needs from the server, in one place. On staging this file is swapped
// for a pretend one (.github/staging/link-api.js), because staging talks to the live Worker, which
// doesn't have what a pull request adds yet. Same names in both.
export { boardCall, currentUser, handleReturn, logout, onAccount, refresh, signedIn } from '../crossword/account.js?v=12';
export { DISCORD_APP, confirmLink, discordAvatar, discordConfig, finishWith, forgetLink, halfLink, pendingLink, startDiscord } from '../games/discord.js?v=6';
export { signInForm } from '../app/signin-form.js?v=1';
