// GENERATED — do not edit by hand.
// Produced by `bun run gen:fields` (scripts/gen-fields.ts) from the live
// request schemas in server/src/actions.ts. Regenerate after changing any
// action's request schema, then rebuild the client.

import type { Actions } from "../../../server/src/actions";
import type { ActionFields } from "./field-props";

/** Input attributes for each action's request fields, keyed by action name and then field name. */
export const FIELDS: ActionFields<typeof Actions> = {
  "getPlatform": {
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "seedFounder": {},
  "createArtist": {
    "name": {
      "name": "name",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "bio": {
      "name": "bio",
      "maxLength": 600
    },
    "location": {
      "name": "location",
      "maxLength": 80
    },
    "tagline": {
      "name": "tagline",
      "maxLength": 120
    },
    "genre": {
      "name": "genre",
      "maxLength": 40
    },
    "website": {
      "name": "website",
      "maxLength": 200
    },
    "avatar": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "banner": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    }
  },
  "claimArtistProfile": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "updateArtist": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "name": {
      "name": "name",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "bio": {
      "name": "bio",
      "maxLength": 600
    },
    "location": {
      "name": "location",
      "maxLength": 80
    },
    "tagline": {
      "name": "tagline",
      "maxLength": 120
    },
    "genre": {
      "name": "genre",
      "maxLength": 40
    },
    "website": {
      "name": "website",
      "maxLength": 200
    },
    "spotifyUrl": {
      "name": "spotifyUrl",
      "maxLength": 200
    },
    "avatar": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "banner": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "removeAvatar": {
      "name": "removeAvatar"
    },
    "removeBanner": {
      "name": "removeBanner"
    }
  },
  "updateListenerProfile": {
    "bio": {
      "name": "bio",
      "maxLength": 600
    },
    "avatar": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "removeAvatar": {
      "name": "removeAvatar"
    }
  },
  "addArtistPhoto": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "caption": {
      "name": "caption",
      "maxLength": 120
    },
    "photo": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    }
  },
  "deleteArtistPhoto": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "uploadTrack": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "title": {
      "name": "title",
      "minLength": 1,
      "required": true,
      "maxLength": 120
    },
    "genre": {
      "name": "genre",
      "minLength": 1,
      "maxLength": 40
    },
    "description": {
      "name": "description",
      "maxLength": 600
    },
    "explicit": {
      "name": "explicit"
    },
    "battleOptIn": {
      "name": "battleOptIn"
    },
    "durationSec": {
      "name": "durationSec",
      "type": "number",
      "step": 1,
      "min": 1,
      "max": 3600
    },
    "audio": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    },
    "cover": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    }
  },
  "updateTrack": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "title": {
      "name": "title",
      "minLength": 1,
      "required": true,
      "maxLength": 120
    },
    "genre": {
      "name": "genre",
      "minLength": 1,
      "required": true,
      "maxLength": 40
    },
    "description": {
      "name": "description",
      "maxLength": 600
    },
    "explicit": {
      "name": "explicit"
    },
    "cover": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    }
  },
  "setTrackVisibility": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "profileOnly": {
      "name": "profileOnly"
    }
  },
  "deleteTrack": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "recordPlay": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "likeTrack": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "becomeHost": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "subscriberName": {
      "name": "subscriberName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "email": {
      "name": "email",
      "minLength": 3,
      "required": true,
      "maxLength": 120
    },
    "stationName": {
      "name": "stationName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "cancelHost": {
    "subscriptionId": {
      "name": "subscriptionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "subscribeReelShelf": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "subscriberName": {
      "name": "subscriberName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "email": {
      "name": "email",
      "minLength": 3,
      "required": true,
      "maxLength": 120
    }
  },
  "cancelReelShelf": {
    "subscriptionId": {
      "name": "subscriptionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "subscribePremium": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "kind": {
      "name": "kind"
    },
    "billing": {
      "name": "billing"
    },
    "subscriberName": {
      "name": "subscriberName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "email": {
      "name": "email",
      "minLength": 3,
      "required": true,
      "maxLength": 120
    }
  },
  "cancelPremium": {
    "subscriptionId": {
      "name": "subscriptionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "uploadPimpAsset": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "slot": {
      "name": "slot"
    },
    "file": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    }
  },
  "deletePimpAsset": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "slot": {
      "name": "slot"
    },
    "decalIndex": {
      "name": "decalIndex",
      "type": "number",
      "step": 1,
      "min": 0
    }
  },
  "savePimpSettings": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "surface": {
      "name": "surface"
    },
    "accentColor": {
      "name": "accentColor",
      "maxLength": 9
    },
    "sectionOrder": {
      "name": "sectionOrder",
      "minLength": 1,
      "maxLength": 24
    },
    "profileSongTrackId": {
      "name": "profileSongTrackId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "nameStyle": {
      "name": "nameStyle",
      "maxLength": 24
    },
    "chatNameColor": {
      "name": "chatNameColor",
      "maxLength": 9
    },
    "chatTextColor": {
      "name": "chatTextColor",
      "maxLength": 9
    },
    "welcomeLine": {
      "name": "welcomeLine",
      "maxLength": 160
    }
  },
  "confirmPimpRoom": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "surface": {
      "name": "surface"
    }
  },
  "uploadPremiumSpotReel": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "video": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 140000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    }
  },
  "deletePremiumSpotReel": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "claimPremiumSpot": {
    "reelId": {
      "name": "reelId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "spotReelId": {
      "name": "spotReelId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "uploadReel": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "video": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 140000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    }
  },
  "deleteReel": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "postReelToCommunity": {
    "reelId": {
      "name": "reelId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "body": {
      "name": "body",
      "maxLength": 500
    }
  },
  "buyReelHighlight": {
    "reelId": {
      "name": "reelId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "grantFreeHostMonth": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationName": {
      "name": "stationName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "revokeFreeHostMonth": {
    "grantId": {
      "name": "grantId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "grantGift": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "kind": {
      "name": "kind"
    }
  },
  "revokeGift": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "kind": {
      "name": "kind"
    }
  },
  "inviteToHost": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "dismissHostInvite": {
    "inviteId": {
      "name": "inviteId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "setSpotlight": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "startsAt": {
      "name": "startsAt",
      "minLength": 1,
      "required": true,
      "maxLength": 64
    }
  },
  "clearSpotlight": {},
  "getStorageUsage": {},
  "cleanupOrphanBlobs": {},
  "sendTip": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "tipperName": {
      "name": "tipperName",
      "maxLength": 60
    },
    "amountCents": {
      "name": "amountCents",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 50,
      "max": 100000
    },
    "message": {
      "name": "message",
      "maxLength": 300
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "sendBoost": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "boosterName": {
      "name": "boosterName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "amountCents": {
      "name": "amountCents",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 100,
      "max": 20000
    },
    "message": {
      "name": "message",
      "maxLength": 300
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "setHostBoostPricing": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "tiers": {
      "name": {
        "name": "name",
        "minLength": 1,
        "maxLength": 40
      },
      "amountCents": {
        "name": "amountCents",
        "type": "number",
        "step": 1,
        "min": 100,
        "max": 20000
      },
      "blurb": {
        "name": "blurb",
        "maxLength": 160
      }
    }
  },
  "resetHostBoostPricing": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "setSubmissionPrice": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "priceCents": {
      "name": "priceCents",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 0,
      "max": 20000
    }
  },
  "openMyHouse": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "setHousePrice": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "priceCents": {
      "name": "priceCents",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 0,
      "max": 20000
    }
  },
  "updateHouse": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "pitch": {
      "name": "pitch",
      "maxLength": 600
    },
    "welcome": {
      "name": "welcome",
      "maxLength": 160
    },
    "accent": {
      "name": "accent",
      "maxLength": 20
    }
  },
  "joinHouse": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "getHouse": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "postHouseMessage": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "reportHouseMessage": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "messageId": {
      "name": "messageId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "createHousePost": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 2000
    }
  },
  "deleteHousePost": {
    "postId": {
      "name": "postId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "commentHousePost": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "postId": {
      "name": "postId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "reactHousePost": {
    "houseArtistId": {
      "name": "houseArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "postId": {
      "name": "postId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "kind": {
      "name": "kind"
    },
    "memberName": {
      "name": "memberName",
      "maxLength": 60
    }
  },
  "updateBlogStyle": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "title": {
      "name": "title",
      "maxLength": 80
    },
    "accent": {
      "name": "accent",
      "maxLength": 20
    }
  },
  "reportTrack": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "reporterName": {
      "name": "reporterName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "reason": {
      "name": "reason"
    },
    "details": {
      "name": "details",
      "maxLength": 400
    }
  },
  "resolveReport": {
    "reportId": {
      "name": "reportId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "decision": {
      "name": "decision"
    }
  },
  "addComment": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "authorName": {
      "name": "authorName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    }
  },
  "deleteComment": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "authorName": {
      "name": "authorName",
      "maxLength": 60
    }
  },
  "reactToTrack": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "reactionType": {
      "name": "reactionType"
    },
    "reactorName": {
      "name": "reactorName",
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "rateTrack": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "rating": {
      "name": "rating"
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "followArtist": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "followerName": {
      "name": "followerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "createShopProduct": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "kind": {
      "name": "kind"
    },
    "title": {
      "name": "title",
      "minLength": 1,
      "required": true,
      "maxLength": 120
    },
    "description": {
      "name": "description",
      "maxLength": 600
    },
    "priceCents": {
      "name": "priceCents",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 50,
      "max": 50000
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "file": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "maxLength": 100
      }
    }
  },
  "deleteShopProduct": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "setShopProductActive": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "active": {
      "name": "active"
    }
  },
  "buyShopProduct": {
    "productId": {
      "name": "productId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "buyerName": {
      "name": "buyerName",
      "maxLength": 60
    },
    "quantity": {
      "name": "quantity",
      "type": "number",
      "step": 1,
      "min": 1,
      "max": 20
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "getShopDownload": {
    "productId": {
      "name": "productId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "setStoreLink": {
    "url": {
      "name": "url",
      "maxLength": 500
    }
  },
  "setPayLink": {
    "url": {
      "name": "url",
      "maxLength": 500
    }
  },
  "tapIn": {
    "listenerKey": {
      "name": "listenerKey",
      "minLength": 1,
      "required": true,
      "maxLength": 200
    }
  },
  "sendCustomPhoto": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "senderName": {
      "name": "senderName",
      "maxLength": 60
    },
    "note": {
      "name": "note",
      "maxLength": 500
    },
    "file": {
      "dataBase64": {
        "name": "dataBase64",
        "minLength": 1,
        "required": true,
        "maxLength": 40000000
      },
      "mimeType": {
        "name": "mimeType",
        "minLength": 1,
        "required": true,
        "maxLength": 100
      }
    }
  },
  "getCustomPhotos": {},
  "deleteCustomPhoto": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "unfollowArtist": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "followerName": {
      "name": "followerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "setStreamLinks": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "twitchUrl": {
      "name": "twitchUrl",
      "maxLength": 300
    },
    "tiktokUrl": {
      "name": "tiktokUrl",
      "maxLength": 300
    },
    "youtubeUrl": {
      "name": "youtubeUrl",
      "maxLength": 300
    }
  },
  "goLive": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "title": {
      "name": "title",
      "maxLength": 120
    },
    "mode": {
      "name": "mode"
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "endLive": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "getShowResults": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "addToLiveQueue": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "removeLiveQueueItem": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "playLiveQueueItem": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "queueItemId": {
      "name": "queueItemId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "advanceLiveQueue": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "setAutoDj": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "enabled": {
      "name": "enabled"
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "advanceAutoDj": {
    "sessionId": {
      "name": "sessionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "fromQueueItemId": {
      "name": "fromQueueItemId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "reportTrackDuration": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "durationSec": {
      "name": "durationSec",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1,
      "max": 3600
    }
  },
  "setSubmissionSettings": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "acceptOfflineSubmissions": {
      "name": "acceptOfflineSubmissions"
    },
    "maxSubmissions": {
      "name": "maxSubmissions",
      "type": "number",
      "step": 1,
      "min": 1,
      "max": 500
    },
    "maxSubmissionsPerListenerPerDay": {
      "name": "maxSubmissionsPerListenerPerDay",
      "type": "number",
      "step": 1,
      "min": 1,
      "max": 100
    }
  },
  "setAutoDjFillQueue": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "enabled": {
      "name": "enabled"
    }
  },
  "setStationSlug": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "slug": {
      "name": "slug",
      "maxLength": 40
    }
  },
  "createStation": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "name": {
      "name": "name",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "renameStation": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "name": {
      "name": "name",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "setCoHost": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "coHostArtistId": {
      "name": "coHostArtistId",
      "type": "number",
      "step": 1,
      "min": 1
    }
  },
  "startConnectOnboarding": {},
  "getMyPayoutStatus": {},
  "cashOut": {},
  "submitTrackToLive": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "submitterName": {
      "name": "submitterName",
      "maxLength": 60
    }
  },
  "requestSong": {
    "hostArtistId": {
      "name": "hostArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "stationId": {
      "name": "stationId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "requestedTitle": {
      "name": "requestedTitle",
      "maxLength": 120
    },
    "requestedArtist": {
      "name": "requestedArtist",
      "maxLength": 120
    },
    "requesterName": {
      "name": "requesterName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "message": {
      "name": "message",
      "maxLength": 300
    }
  },
  "resolveSongRequest": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "decision": {
      "name": "decision"
    }
  },
  "playSongRequest": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "postLiveChatMessage": {
    "sessionId": {
      "name": "sessionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "authorName": {
      "name": "authorName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "deleteLiveChatMessage": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "tuneInLive": {
    "sessionId": {
      "name": "sessionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "heartbeatLiveListener": {
    "sessionId": {
      "name": "sessionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "listenerKey": {
      "name": "listenerKey",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "leaveLiveListener": {
    "sessionId": {
      "name": "sessionId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "listenerKey": {
      "name": "listenerKey",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "createPlaylist": {
    "ownerName": {
      "name": "ownerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "title": {
      "name": "title",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "description": {
      "name": "description",
      "maxLength": 300
    }
  },
  "updatePlaylist": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "title": {
      "name": "title",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "description": {
      "name": "description",
      "maxLength": 300
    },
    "ownerName": {
      "name": "ownerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "deletePlaylist": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "ownerName": {
      "name": "ownerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "addTrackToPlaylist": {
    "playlistId": {
      "name": "playlistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "ownerName": {
      "name": "ownerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "removeTrackFromPlaylist": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "ownerName": {
      "name": "ownerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    }
  },
  "saveToLibrary": {
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "removeFromLibrary": {
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "addToQueue": {
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "removeFromQueue": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "clearQueue": {
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "moveQueueItem": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "direction": {
      "name": "direction"
    },
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "queuePlaylist": {
    "listenerName": {
      "name": "listenerName",
      "minLength": 1,
      "required": true,
      "maxLength": 60
    },
    "playlistId": {
      "name": "playlistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "maxLength": 80
    }
  },
  "voteBattle": {
    "battleId": {
      "name": "battleId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "voterKey": {
      "name": "voterKey",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "humanCheck": {
      "name": "humanCheck"
    }
  },
  "removeFromBattle": {
    "battleId": {
      "name": "battleId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "setTrackBattleOptIn": {
    "trackId": {
      "name": "trackId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "battleOptIn": {
      "name": "battleOptIn"
    }
  },
  "sendDirectMessage": {
    "recipientArtistId": {
      "name": "recipientArtistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 1000
    }
  },
  "getDirectMessages": {},
  "getDirectMessageThread": {
    "artistId": {
      "name": "artistId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "translateMessages": {
    "targetLang": {
      "name": "targetLang"
    },
    "items": {
      "kind": {
        "name": "kind"
      },
      "id": {
        "name": "id",
        "type": "number",
        "step": 1,
        "min": 1
      }
    }
  },
  "getCommunityRoom": {
    "beforeId": {
      "name": "beforeId",
      "type": "number",
      "step": 1,
      "min": 1
    },
    "presenceKey": {
      "name": "presenceKey",
      "minLength": 1,
      "maxLength": 80
    }
  },
  "postCommunityMessage": {
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    }
  },
  "deleteCommunityMessage": {
    "id": {
      "name": "id",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  },
  "reportCommunityMessage": {
    "messageId": {
      "name": "messageId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "reason": {
      "name": "reason"
    },
    "details": {
      "name": "details",
      "maxLength": 400
    }
  },
  "resolveCommunityReport": {
    "reportId": {
      "name": "reportId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    },
    "decision": {
      "name": "decision"
    }
  },
  "markCommunityRead": {
    "upToId": {
      "name": "upToId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 0
    }
  },
  "markNotificationsRead": {
    "upToId": {
      "name": "upToId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 0
    }
  },
  "setCommunityPin": {
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 300
    }
  },
  "deleteMyProfile": {
    "confirmName": {
      "name": "confirmName",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "listMediaComments": {
    "targetType": {
      "name": "targetType"
    },
    "targetKey": {
      "name": "targetKey",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    }
  },
  "addMediaComment": {
    "targetType": {
      "name": "targetType"
    },
    "targetKey": {
      "name": "targetKey",
      "minLength": 1,
      "required": true,
      "maxLength": 80
    },
    "body": {
      "name": "body",
      "minLength": 1,
      "required": true,
      "maxLength": 500
    }
  },
  "deleteMediaComment": {
    "commentId": {
      "name": "commentId",
      "type": "number",
      "step": 1,
      "required": true,
      "min": 1
    }
  }
} as const;
