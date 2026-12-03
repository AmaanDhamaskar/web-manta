// lint-as: packages/harness/src/run.ts
// expect: none
// "react" inside another word is not a React library to the pattern.
import "preact";
import "reactive-streams";
import "@reactivex/rxjs";
import "reactor";
