# Youth Connect Hub

I want to create a community based website. It is christian youth based community and events are being conducted. there are sunday cermons and meetings after the sunday service and all and a group of members have being selected as the execom

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/519583bc-c47f-45ef-9de7-e53283be9a10).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

### Local carol van tracking

1. Copy `.env.example` to `.env` and configure the site admin session and Firebase web app. Use a development Firebase project when testing.
2. Apply `firestore.rules` to that project. Enable Firebase Email/Password sign-in and provision a Firebase user with the existing `admin: true` custom claim.
3. Start `npm run dev`. Open `/secru`, sign into the dashboard, and connect the Firebase admin account under **Route Tracker**.
4. Open a route. Edit each consenting household’s stop and enter its latitude and longitude to show a public pin. Stops without a pin still appear in the route list.
5. On the phone in the van, open the route over HTTPS and press **Start Tracking**. Open `/tracker` in a second browser to see the live map. Press **Stop Tracking** at the end of the round.

Use localhost for desktop GPS testing. Keep the tracking page visible on the phone, since the browser may suspend GPS when the screen is locked or the page is in the background. The viewer hides the van pin after 45 seconds without a fresh update. Firestore keeps only the latest fix, which is deleted when **Stop Tracking** succeeds.

OpenStreetMap provides tiles and OSRM calculates the planned route from public stop pins. The ETA is a rough driving estimate using distance and an assumed average speed.
