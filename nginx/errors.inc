# The error pages (README 錯誤頁), included at the server level and in every location that sets
# error_page itself (an error_page there drops all the inherited ones): the site's page, or under
# /api/ PocketBase's JSON shape (the $trip_e… maps in trip2077.conf). 403 is set where this is
# included: the truth at the server level, 404 on the home-network-only paths.
error_page 400 $trip_e400;
error_page 404 $trip_e404;
error_page 405 $trip_e405;
error_page 413 $trip_e413;
error_page 414 $trip_e414;
error_page 429 $trip_e429;
error_page 500 $trip_e500;
error_page 502 $trip_e502;
error_page 503 $trip_e503;
error_page 504 $trip_e504;
error_page 401 402 406 408 409 410 411 412 415 416 417 421 422 423 424 425 426 428 431 451 494 $trip_e4xx;
error_page 501 505 506 507 508 510 511 $trip_e5xx;
