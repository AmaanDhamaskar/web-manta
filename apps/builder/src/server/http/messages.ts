// The project API's own words for the person: what happened, then what to do.
// No ids, paths, codes or system words, and only the vocabulary of
// docs/ui-guidelines.md section 9. The store's words are its own
// (`server/store/messages.ts`) and are passed on as they are.

export const routeMessages = {
  unreadable:
    "This couldn't be done, because the builder sent something it couldn't read. Nothing was changed. Reload the page and try again.",
  invalid:
    "This couldn't be done, because the builder sent something it doesn't take. Nothing was changed. Reload the page and try again.",
  unsupportedContent:
    "This couldn't be done, because it was sent in a form the builder doesn't take. Nothing was changed. Reload the page and try again.",
  otherOrigin:
    "This was refused, because it came from another website, not from the builder. Nothing was changed. Open the builder itself to make changes.",
  methodNotAllowed:
    "The builder can't do that here. Nothing was changed. Reload the page and try again.",
  notFound: "There's nothing here. Go back to your sites and choose one.",
  addressExtra:
    "This address has something in it the builder doesn't take. Nothing was changed. Reload the page and try again.",
  requestTooLarge:
    "This is too big to send in one go. Nothing was changed. Reload the page and try again.",
  changeOnlyOwner:
    "A change sent to the builder is always yours: changes by the AI are made by the builder itself. Nothing was changed. Reload the page and try again.",
  pictureNotAChange:
    "A picture can only be added from your computer, not as part of another change. Nothing was changed. Add the picture again.",
} as const;
