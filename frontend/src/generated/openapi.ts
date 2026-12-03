/* Generated from FastAPI by backend/scripts/export_openapi.py. */
export const openapi = {
  "openapi": "3.1.0",
  "info": {
    "title": "knut-vandrar API",
    "version": "0.1.0"
  },
  "paths": {
    "/api/admin-listings/{resource}": {
      "get": {
        "tags": [
          "admin"
        ],
        "summary": "List Entities",
        "operationId": "list_entities_api_admin_listings__resource__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "resource",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "hikes",
                "locations",
                "regions",
                "achievements",
                "photos",
                "page-locales",
                "track-collections"
              ],
              "type": "string",
              "title": "Resource"
            }
          },
          {
            "name": "q",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "maxLength": 120,
              "default": "",
              "title": "Q"
            }
          },
          {
            "name": "sort",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "title-asc",
                "title-desc",
                "recent"
              ],
              "type": "string",
              "default": "title-asc",
              "title": "Sort"
            }
          },
          {
            "name": "status",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "maxLength": 32
                },
                {
                  "type": "null"
                }
              ],
              "title": "Status"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 20,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          },
          {
            "name": "grouped",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Grouped"
            }
          },
          {
            "name": "entity_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_AdminListItem_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/admin-search": {
      "get": {
        "tags": [
          "admin"
        ],
        "summary": "Search",
        "operationId": "search_api_admin_search_get",
        "parameters": [
          {
            "name": "q",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "title": "Q"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 25,
              "minimum": 1,
              "default": 8,
              "title": "Limit"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/SearchHit"
                  },
                  "title": "Response Search Api Admin Search Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/admin-listings/locations/directory": {
      "get": {
        "tags": [
          "admin"
        ],
        "summary": "Location Directory",
        "operationId": "location_directory_api_admin_listings_locations_directory_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 100,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          },
          {
            "name": "entity_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_AdminLocationRow_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/admin-listings/locations/{location_id}/{relation}": {
      "get": {
        "tags": [
          "admin"
        ],
        "summary": "Location Links",
        "operationId": "location_links_api_admin_listings_locations__location_id___relation__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          },
          {
            "name": "relation",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "hikes",
                "track-collections"
              ],
              "type": "string",
              "title": "Relation"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 100,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_NamedLocationLink_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/hikes/{hike_id}/photos": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "List Photos",
        "operationId": "list_photos_api_hikes__hike_id__photos_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "en",
                "sv",
                "cs"
              ],
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 24,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_PhotoRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "photos"
        ],
        "summary": "Upload Photo",
        "operationId": "upload_photo_api_hikes__hike_id__photos_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          },
          {
            "name": "request_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Request Id"
            }
          }
        ],
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/octet-stream": {
              "schema": {
                "type": "string",
                "format": "binary"
              }
            }
          }
        }
      }
    },
    "/api/photos/{photo_id}": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "Get Photo",
        "operationId": "get_photo_api_photos__photo_id__get",
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "en",
                "sv",
                "cs"
              ],
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "photos"
        ],
        "summary": "Patch Photo",
        "operationId": "patch_photo_api_photos__photo_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "photos"
        ],
        "summary": "Update Photo",
        "operationId": "update_photo_api_photos__photo_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PhotoWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "photos"
        ],
        "summary": "Delete Photo",
        "operationId": "delete_photo_api_photos__photo_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/photos/order": {
      "put": {
        "tags": [
          "photos"
        ],
        "summary": "Reorder Photos",
        "operationId": "reorder_photos_api_hikes__hike_id__photos_order_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PhotoOrder"
              }
            }
          }
        },
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/photos/{photo_id}/images/{variant}/{digest}": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "Get Image",
        "operationId": "get_image_api_photos__photo_id__images__variant___digest__get",
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          },
          {
            "name": "variant",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "thumbnail",
                "fullscreen"
              ],
              "type": "string",
              "title": "Variant"
            }
          },
          {
            "name": "digest",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Digest"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/photos/{photo_id}/original": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "Get Original",
        "operationId": "get_original_api_photos__photo_id__original_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "photo_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Photo Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/photos": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "All Photos",
        "operationId": "all_photos_api_photos_get",
        "parameters": [
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 24,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_PhotoRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/discovery/hikes": {
      "get": {
        "tags": [
          "discovery"
        ],
        "summary": "Discover Hikes",
        "operationId": "discover_hikes_api_discovery_hikes_get",
        "parameters": [
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 100,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_HikeDiscoveryRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/planned-map": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Planned Map",
        "operationId": "get_planned_map_api_hikes__hike_id__planned_map_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PlannedMap"
                }
              }
            }
          },
          "404": {
            "description": "The planned route is unavailable"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/stages": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Admin Stages",
        "operationId": "get_admin_stages_api_hikes__hike_id__stages_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/AdminStageRead"
                  },
                  "title": "Response Get Admin Stages Api Hikes  Hike Id  Stages Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/hikes/{hike_id}/stages/{track_id}": {
      "patch": {
        "tags": [
          "tracking"
        ],
        "summary": "Patch Stage Override",
        "operationId": "patch_stage_override_api_hikes__hike_id__stages__track_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "track_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Track Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AdminStageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "tracking"
        ],
        "summary": "Put Stage Override",
        "operationId": "put_stage_override_api_hikes__hike_id__stages__track_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "track_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Track Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/StageOverride"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AdminStageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/route.gpx": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Download Route",
        "operationId": "download_route_api_hikes__hike_id__route_gpx_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/gpx+xml": {}
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/tracking-progress": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Tracking Progress",
        "operationId": "get_tracking_progress_api_hikes__hike_id__tracking_progress_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Progress"
                }
              }
            }
          },
          "404": {
            "description": "Live tracking or the planned route is unavailable"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/tracking-replay": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Tracking Replay",
        "operationId": "get_tracking_replay_api_hikes__hike_id__tracking_replay_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "at",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "date-time"
                },
                {
                  "type": "null"
                }
              ],
              "title": "At"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Replay"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/overnight-stays": {
      "get": {
        "tags": [
          "overnights"
        ],
        "summary": "List Overnight Stays",
        "operationId": "list_overnight_stays_api_hikes__hike_id__overnight_stays_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/OvernightStayRead"
                  },
                  "title": "Response List Overnight Stays Api Hikes  Hike Id  Overnight Stays Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "overnights"
        ],
        "summary": "Create Overnight Stay",
        "operationId": "create_overnight_stay_api_hikes__hike_id__overnight_stays_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          },
          {
            "name": "request_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Request Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/OvernightStayWrite"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/OvernightStayRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/overnight-stays/review": {
      "get": {
        "tags": [
          "overnights"
        ],
        "summary": "Review Overnight Stays",
        "operationId": "review_overnight_stays_api_hikes__hike_id__overnight_stays_review_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/OvernightStayRead"
                  },
                  "title": "Response Review Overnight Stays Api Hikes  Hike Id  Overnight Stays Review Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/hikes/{hike_id}/overnight-stays/{stay_id}/nearby-pois": {
      "get": {
        "tags": [
          "overnights"
        ],
        "summary": "List Nearby Overnight Pois",
        "operationId": "list_nearby_overnight_pois_api_hikes__hike_id__overnight_stays__stay_id__nearby_pois_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "stay_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stay Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/OvernightPoiRead"
                  },
                  "title": "Response List Nearby Overnight Pois Api Hikes  Hike Id  Overnight Stays  Stay Id  Nearby Pois Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/hikes/{hike_id}/overnight-stays/{stay_id}": {
      "patch": {
        "tags": [
          "overnights"
        ],
        "summary": "Patch Overnight",
        "operationId": "patch_overnight_api_hikes__hike_id__overnight_stays__stay_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "stay_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stay Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/OvernightStayRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "overnights"
        ],
        "summary": "Replace Overnight Stay",
        "operationId": "replace_overnight_stay_api_hikes__hike_id__overnight_stays__stay_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "stay_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stay Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/OvernightStayWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/OvernightStayRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "overnights"
        ],
        "summary": "Delete Overnight Stay",
        "operationId": "delete_overnight_stay_api_hikes__hike_id__overnight_stays__stay_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "stay_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stay Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/settings/mapshare": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Mapshare Settings",
        "operationId": "get_mapshare_settings_api_settings_mapshare_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MapShareSettings"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "x-admin-only": true
      },
      "put": {
        "tags": [
          "tracking"
        ],
        "summary": "Put Mapshare Settings",
        "operationId": "put_mapshare_settings_api_settings_mapshare_put",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/MapShareSettings"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MapShareSettings"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      },
      "patch": {
        "tags": [
          "tracking"
        ],
        "summary": "Patch Mapshare Settings",
        "operationId": "patch_mapshare_settings_api_settings_mapshare_patch",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MapShareSettings"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/settings/mapshare/connection-test": {
      "post": {
        "tags": [
          "tracking"
        ],
        "summary": "Test Connection",
        "operationId": "test_connection_api_settings_mapshare_connection_test_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "configuration_revision",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Configuration Revision"
            }
          }
        ],
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "anyOf": [
                  {
                    "$ref": "#/components/schemas/ConnectionTestRequest"
                  },
                  {
                    "type": "null"
                  }
                ],
                "title": "Body"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MapShareConnection"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/settings/mapshare/discovery": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Discovery",
        "operationId": "get_discovery_api_settings_mapshare_discovery_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/DiscoveryState"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "x-admin-only": true
      },
      "put": {
        "tags": [
          "tracking"
        ],
        "summary": "Set Discovery",
        "operationId": "set_discovery_api_settings_mapshare_discovery_put",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/DiscoverySetting"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/DiscoveryState"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/settings/mapshare/operations": {
      "get": {
        "tags": [
          "tracking"
        ],
        "summary": "Get Operations",
        "operationId": "get_operations_api_settings_mapshare_operations_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MapShareOperations"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "x-admin-only": true
      }
    },
    "/api/hike-imports/preview": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Preview Source",
        "operationId": "preview_source_api_hike_imports_preview_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "role",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "planning",
                    "recorded",
                    "mapshare"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Role"
            }
          },
          {
            "name": "archive",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Archive"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SourcePreview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hike-imports/preview-trail": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Preview Trail",
        "operationId": "preview_trail_api_hike_imports_preview_trail_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TrailTimeZoneRequest"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TrailTimeZonePreview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/hike-imports": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Create Import",
        "operationId": "create_import_api_hike_imports_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/HikeImport"
              }
            }
          },
          "required": true
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeSourceImport"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/hike-imports/{hike_id}/sources": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Supplement",
        "operationId": "supplement_api_hike_imports__hike_id__sources_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/HikeImport"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeSourceImport"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hike-imports/{hike_id}/publish": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Publish",
        "operationId": "publish_api_hike_imports__hike_id__publish_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ImportedHike"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/replay/sources": {
      "get": {
        "tags": [
          "replay"
        ],
        "summary": "Sources",
        "operationId": "sources_api_admin_replay_sources_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "items": {
                    "$ref": "#/components/schemas/ReplaySource"
                  },
                  "type": "array",
                  "title": "Response Sources Api Admin Replay Sources Get"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/replay/sources/{source_id}": {
      "post": {
        "tags": [
          "replay"
        ],
        "summary": "Duplicate",
        "operationId": "duplicate_api_admin_replay_sources__source_id__post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "source_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Source Id"
            }
          }
        ],
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReplaySource"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/operational-replay": {
      "get": {
        "tags": [
          "replay"
        ],
        "summary": "Status",
        "operationId": "status_api_hikes__hike_id__operational_replay_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReplayState"
                }
              }
            }
          },
          "404": {
            "description": "Operational replay is unavailable"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/admin/replay/{hike_id}/control": {
      "post": {
        "tags": [
          "replay"
        ],
        "summary": "Control",
        "operationId": "control_api_admin_replay__hike_id__control_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ReplayControl"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReplayState"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "List Hikes",
        "operationId": "list_hikes_api_hikes_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 10,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          },
          {
            "name": "category",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "long_distance",
                    "multi_day"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Category"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_HikeSummaryRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/ongoing": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Ongoing Hike",
        "operationId": "get_ongoing_hike_api_hikes_ongoing_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/OngoingHikeRead"
                    },
                    {
                      "type": "null"
                    }
                  ],
                  "title": "Response Get Ongoing Hike Api Hikes Ongoing Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/neighbors/{locale}": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Hike Neighbors",
        "description": "Adjacent translated hikes in the same stable order as the public hike listing.",
        "operationId": "get_hike_neighbors_api_hikes__hike_id__neighbors__locale__get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeNeighborsRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Hike",
        "operationId": "get_hike_api_hikes__hike_id__get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeRead"
                }
              }
            }
          },
          "404": {
            "description": "Hike translation not found"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "hikes"
        ],
        "summary": "Patch Hike",
        "operationId": "patch_hike_api_hikes__hike_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "hikes"
        ],
        "summary": "Replace Hike",
        "operationId": "replace_hike_api_hikes__hike_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/HikeWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "hikes"
        ],
        "summary": "Delete Hike",
        "operationId": "delete_hike_api_hikes__hike_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/cover-image": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Hike Cover Image",
        "operationId": "get_hike_cover_image_api_hikes__hike_id__cover_image_get",
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "variant",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "card",
                    "mobile",
                    "desktop",
                    "wide"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Variant"
            }
          },
          {
            "name": "v",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "V"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Image bytes",
            "content": {
              "image/png": {},
              "image/jpeg": {},
              "image/gif": {},
              "image/webp": {},
              "image/avif": {},
              "image/svg+xml": {}
            }
          },
          "307": {
            "description": "Cover has a newer version"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "put": {
        "tags": [
          "hikes"
        ],
        "summary": "Upload Hike Cover Image",
        "operationId": "upload_hike_cover_image_api_hikes__hike_id__cover_image_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/octet-stream": {
              "schema": {
                "type": "string",
                "format": "binary"
              }
            }
          }
        }
      },
      "delete": {
        "tags": [
          "hikes"
        ],
        "summary": "Delete Hike Cover Image",
        "operationId": "delete_hike_cover_image_api_hikes__hike_id__cover_image_delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{locale}/{slug}": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Hike By Slug",
        "operationId": "get_hike_by_slug_api_hikes__locale___slug__get",
        "parameters": [
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "slug",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Slug"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeRead"
                }
              }
            }
          },
          "308": {
            "description": "Old slug"
          },
          "404": {
            "description": "Hike translation not found"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hikes/{hike_id}/completion-preview": {
      "post": {
        "tags": [
          "hikes"
        ],
        "summary": "Completion Preview",
        "operationId": "completion_preview_api_hikes__hike_id__completion_preview_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "cutoff",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "format": "date-time",
              "title": "Cutoff"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CompletionPreview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "hikes"
        ],
        "summary": "Update Translation Review",
        "operationId": "update_translation_review_api_hikes__hike_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TranslationReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeLocalizedRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hikes/{hike_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "hikes"
        ],
        "summary": "Patch Translation",
        "operationId": "patch_translation_api_hikes__hike_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeLocalizedRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "hikes"
        ],
        "summary": "Override Hike Translation",
        "operationId": "override_hike_translation_api_hikes__hike_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/HikeEnglishContent"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeLocalizedRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/track-collections": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "List Collections",
        "operationId": "list_collections_api_track_collections_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Location Id"
            }
          },
          {
            "name": "hike_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Hike Id"
            }
          },
          {
            "name": "unattached",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Unattached"
            }
          },
          {
            "name": "attachment",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "unattached",
                    "trail",
                    "hike"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Attachment"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 20,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TrackCollectionRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/track-collections/{collection_id}/routes": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "Trail Files",
        "operationId": "trail_files_api_track_collections__collection_id__routes_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "collection_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Collection Id"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 20,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TrailFileRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/track-collections/reviews": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "List Reviews",
        "operationId": "list_reviews_api_track_collections_reviews_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 20,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_ReviewSummary_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      },
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Upload Review",
        "operationId": "upload_review_api_track_collections_reviews_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CollectionReview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/track-collections/reviews/{draft_id}": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "Get Review",
        "operationId": "get_review_api_track_collections_reviews__draft_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Draft Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CollectionReview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      },
      "patch": {
        "tags": [
          "tracks"
        ],
        "summary": "Patch Review",
        "operationId": "patch_review_api_track_collections_reviews__draft_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Draft Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CollectionReview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "tracks"
        ],
        "summary": "Save Review",
        "operationId": "save_review_api_track_collections_reviews__draft_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Draft Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__tracks__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CollectionReview"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "tracks"
        ],
        "summary": "Delete Review",
        "operationId": "delete_review_api_track_collections_reviews__draft_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Draft Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Expected"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/track-collections/reviews/{draft_id}/finish": {
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Finish Review",
        "operationId": "finish_review_api_track_collections_reviews__draft_id__finish_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Draft Id"
            }
          }
        ],
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "anyOf": [
                  {
                    "$ref": "#/components/schemas/CollectionReview"
                  },
                  {
                    "type": "null"
                  }
                ],
                "title": "Expected"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TrackCollectionDetail"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/track-collections/{collection_id}": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "Get Collection",
        "operationId": "get_collection_api_track_collections__collection_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "collection_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Collection Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TrackCollectionDetail"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      },
      "patch": {
        "tags": [
          "tracks"
        ],
        "summary": "Patch Collection",
        "operationId": "patch_collection_api_track_collections__collection_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "collection_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Collection Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TrackCollectionDetail"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "tracks"
        ],
        "summary": "Edit Collection",
        "operationId": "edit_collection_api_track_collections__collection_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "collection_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Collection Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TrackCollectionWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TrackCollectionDetail"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "tracks"
        ],
        "summary": "Delete Collection",
        "operationId": "delete_collection_api_track_collections__collection_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "collection_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Collection Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/locations": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "List Locations",
        "operationId": "list_locations_api_locations_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 10,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_LocationRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "locations"
        ],
        "summary": "Create Location",
        "operationId": "create_location_api_locations_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/LocationWrite"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/locations/{location_id}": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Get Location",
        "operationId": "get_location_api_locations__location_id__get",
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "locations"
        ],
        "summary": "Patch Location",
        "operationId": "patch_location_api_locations__location_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "locations"
        ],
        "summary": "Update Location",
        "operationId": "update_location_api_locations__location_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/LocationWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "locations"
        ],
        "summary": "Delete Location",
        "operationId": "delete_location_api_locations__location_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/locations/{location_id}/logo": {
      "put": {
        "tags": [
          "locations"
        ],
        "summary": "Upload Location Logo",
        "operationId": "upload_location_logo_api_locations__location_id__logo_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/octet-stream": {
              "schema": {
                "type": "string",
                "format": "binary"
              }
            }
          }
        }
      },
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Get Location Logo",
        "operationId": "get_location_logo_api_locations__location_id__logo_get",
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Image bytes",
            "content": {
              "image/png": {},
              "image/jpeg": {},
              "image/gif": {},
              "image/webp": {},
              "image/avif": {},
              "image/svg+xml": {}
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "delete": {
        "tags": [
          "locations"
        ],
        "summary": "Delete Location Logo",
        "operationId": "delete_location_logo_api_locations__location_id__logo_delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "location_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Location Id"
            }
          },
          {
            "name": "expected",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Expected"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/": {
      "get": {
        "tags": [
          "health"
        ],
        "summary": "Root",
        "description": "Return a small API welcome payload.",
        "operationId": "root__get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "additionalProperties": {
                    "type": "string"
                  },
                  "type": "object",
                  "title": "Response Root  Get"
                }
              }
            }
          }
        }
      }
    },
    "/api/health": {
      "get": {
        "tags": [
          "health"
        ],
        "summary": "Health",
        "description": "Report healthy only when the API can reach its database.",
        "operationId": "health_api_health_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "additionalProperties": {
                    "type": "string"
                  },
                  "type": "object",
                  "title": "Response Health Api Health Get"
                }
              }
            }
          },
          "503": {
            "description": "Database unavailable",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HealthUnavailable"
                }
              }
            }
          }
        }
      }
    },
    "/health": {
      "get": {
        "tags": [
          "health"
        ],
        "summary": "Health",
        "description": "Report healthy only when the API can reach its database.",
        "operationId": "health_health_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "additionalProperties": {
                    "type": "string"
                  },
                  "type": "object",
                  "title": "Response Health Health Get"
                }
              }
            }
          },
          "503": {
            "description": "Database unavailable",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HealthUnavailable"
                }
              }
            }
          }
        }
      }
    },
    "/api/regions/{entity_id}": {
      "patch": {
        "tags": [
          "region"
        ],
        "summary": "Patch Region",
        "operationId": "patch_region_api_regions__entity_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "get": {
        "tags": [
          "region"
        ],
        "summary": "Get Region",
        "operationId": "get_region_api_regions__entity_id__get",
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "put": {
        "tags": [
          "region"
        ],
        "summary": "Update Region",
        "operationId": "update_region_api_regions__entity_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RegionWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "region"
        ],
        "summary": "Delete Region",
        "operationId": "delete_region_api_regions__entity_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/regions": {
      "post": {
        "tags": [
          "region"
        ],
        "summary": "Create Region",
        "operationId": "create_region_api_regions_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          },
          {
            "name": "request_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Request Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RegionWrite"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "get": {
        "tags": [
          "region"
        ],
        "summary": "List Region",
        "operationId": "list_region_api_regions_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 10,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          },
          {
            "name": "hike_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_RegionRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/hike-geographic-labels/{entity_id}": {
      "get": {
        "summary": "Read Geographic Label",
        "operationId": "read_geographic_label_api_hike_geographic_labels__entity_id__get",
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeGeographicLabelRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/achievements/{entity_id}": {
      "patch": {
        "tags": [
          "achievement"
        ],
        "summary": "Patch Achievement",
        "operationId": "patch_achievement_api_achievements__entity_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "get": {
        "tags": [
          "achievement"
        ],
        "summary": "Get Achievement",
        "operationId": "get_achievement_api_achievements__entity_id__get",
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      },
      "put": {
        "tags": [
          "achievement"
        ],
        "summary": "Update Achievement",
        "operationId": "update_achievement_api_achievements__entity_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AchievementWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "achievement"
        ],
        "summary": "Delete Achievement",
        "operationId": "delete_achievement_api_achievements__entity_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/achievements": {
      "post": {
        "tags": [
          "achievement"
        ],
        "summary": "Create Achievement",
        "operationId": "create_achievement_api_achievements_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          },
          {
            "name": "request_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Request Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AchievementWrite"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "get": {
        "tags": [
          "achievement"
        ],
        "summary": "List Achievement",
        "operationId": "list_achievement_api_achievements_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 10,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          },
          {
            "name": "hike_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_AchievementRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/photos/{entity_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "photo translations"
        ],
        "summary": "Review",
        "operationId": "review_api_photos__entity_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__authored__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReviewWrite-Output"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/photos/{entity_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "photo translations"
        ],
        "summary": "Patch Photo Translation",
        "operationId": "patch_photo_translation_api_photos__entity_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "photo translations"
        ],
        "summary": "Override Photo Translation",
        "operationId": "override_photo_translation_api_photos__entity_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PhotoEnglish"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PhotoRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/locations/{entity_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "location translations"
        ],
        "summary": "Review",
        "operationId": "review_api_locations__entity_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__authored__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReviewWrite-Output"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/locations/{entity_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "location translations"
        ],
        "summary": "Patch Location Translation",
        "operationId": "patch_location_translation_api_locations__entity_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "location translations"
        ],
        "summary": "Override Location Translation",
        "operationId": "override_location_translation_api_locations__entity_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/LocationEnglish"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/regions/{entity_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "region translations"
        ],
        "summary": "Review",
        "operationId": "review_api_regions__entity_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__authored__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReviewWrite-Output"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/regions/{entity_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "region translations"
        ],
        "summary": "Patch Region Translation",
        "operationId": "patch_region_translation_api_regions__entity_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "region translations"
        ],
        "summary": "Override Region Translation",
        "operationId": "override_region_translation_api_regions__entity_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RegionEnglish"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RegionRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hike-geographic-labels/{entity_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "hike_geographic_label translations"
        ],
        "summary": "Review",
        "operationId": "review_api_hike_geographic_labels__entity_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__authored__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReviewWrite-Output"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/hike-geographic-labels/{entity_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "hike_geographic_label translations"
        ],
        "summary": "Patch Hike Geographic Label Translation",
        "operationId": "patch_hike_geographic_label_translation_api_hike_geographic_labels__entity_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeGeographicLabelRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "hike_geographic_label translations"
        ],
        "summary": "Override Hike Geographic Label Translation",
        "operationId": "override_hike_geographic_label_translation_api_hike_geographic_labels__entity_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/HikeGeographicLabelContent"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HikeGeographicLabelRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/achievements/{entity_id}/translations/{locale}/review": {
      "put": {
        "tags": [
          "achievement translations"
        ],
        "summary": "Review",
        "operationId": "review_api_achievements__entity_id__translations__locale__review_put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/knut_vandrar_backend__api__authored__ReviewWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReviewWrite-Output"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/achievements/{entity_id}/translations/{locale}": {
      "patch": {
        "tags": [
          "achievement translations"
        ],
        "summary": "Patch Achievement Translation",
        "operationId": "patch_achievement_translation_api_achievements__entity_id__translations__locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          },
          {
            "name": "draft_owner",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Draft Owner"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "put": {
        "tags": [
          "achievement translations"
        ],
        "summary": "Override Achievement Translation",
        "operationId": "override_achievement_translation_api_achievements__entity_id__translations__locale__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AchievementEnglish"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AchievementRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/translations/requeue": {
      "post": {
        "tags": [
          "translations"
        ],
        "summary": "Requeue Translations",
        "description": "Explicitly request flagged translations, or opt in to missing/outdated text.\n\nOptional entity and locale filters restrict the request. Manual overrides are\nalways protected. The worker processes the jobs; this endpoint never calls AI.",
        "operationId": "requeue_translations_api_translations_requeue_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "anyOf": [
                  {
                    "$ref": "#/components/schemas/RequeueWrite"
                  },
                  {
                    "type": "null"
                  }
                ],
                "title": "Payload"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RequeueRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/translations/candidates": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "List Translation Candidates",
        "description": "Preview the selected explicit-request scope without changing any state.",
        "operationId": "list_translation_candidates_api_translations_candidates_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "include_outdated",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Include Outdated"
            }
          },
          {
            "name": "entity_type",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "hike",
                    "location",
                    "region",
                    "achievement",
                    "photo",
                    "hike_geographic_label"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity Type"
            }
          },
          {
            "name": "entity_id",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "string",
                  "format": "uuid"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity Id"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "sv",
                    "cs"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Locale"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "default": 10,
              "title": "Limit"
            }
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "default": 0,
              "title": "Offset"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TranslationCandidateRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/pages": {
      "get": {
        "tags": [
          "pages"
        ],
        "summary": "Discover",
        "operationId": "discover_api_pages_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "items": {
                    "$ref": "#/components/schemas/PageSummary"
                  },
                  "type": "array",
                  "title": "Response Discover Api Pages Get"
                }
              }
            }
          },
          "500": {
            "description": "Could not load pages"
          }
        }
      }
    },
    "/api/pages/{page_key}": {
      "get": {
        "tags": [
          "pages"
        ],
        "summary": "Get Page",
        "operationId": "get_page_api_pages__page_key__get",
        "parameters": [
          {
            "name": "page_key",
            "in": "path",
            "required": true,
            "schema": {
              "$ref": "#/components/schemas/PageKey"
            }
          },
          {
            "name": "locale",
            "in": "query",
            "required": true,
            "schema": {
              "enum": [
                "sv",
                "en",
                "cs"
              ],
              "type": "string",
              "title": "Locale"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PublicPage"
                }
              }
            }
          },
          "404": {
            "description": "Page not found"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          }
        }
      }
    },
    "/api/page-locales": {
      "get": {
        "tags": [
          "pages"
        ],
        "summary": "Listing",
        "operationId": "listing_api_page_locales_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 10,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          },
          {
            "name": "offset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 0,
              "description": "Number of entries to skip",
              "default": 0,
              "title": "Offset"
            },
            "description": "Number of entries to skip"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_PageRead_"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      },
      "post": {
        "tags": [
          "pages"
        ],
        "summary": "Create",
        "operationId": "create_api_page_locales_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PageWrite"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/page-locales/drafts": {
      "post": {
        "tags": [
          "pages"
        ],
        "summary": "Create Draft",
        "operationId": "create_draft_api_page_locales_drafts_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PageDraftWrite"
              }
            }
          },
          "required": true
        },
        "responses": {
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/page-locales/{entity_id}": {
      "patch": {
        "tags": [
          "pages"
        ],
        "summary": "Patch Page",
        "operationId": "patch_page_api_page_locales__entity_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SectionPatch"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "get": {
        "tags": [
          "pages"
        ],
        "summary": "Detail",
        "operationId": "detail_api_page_locales__entity_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      },
      "put": {
        "tags": [
          "pages"
        ],
        "summary": "Update",
        "operationId": "update_api_page_locales__entity_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PageWrite"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "pages"
        ],
        "summary": "Delete",
        "operationId": "delete_api_page_locales__entity_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PageRead"
              }
            }
          }
        },
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/page-locales/{entity_id}/publication": {
      "post": {
        "tags": [
          "pages"
        ],
        "summary": "Change Publication",
        "operationId": "change_publication_api_page_locales__entity_id__publication_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "entity_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Entity Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PageRead"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PageRead"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/field": {
      "get": {
        "tags": [
          "field"
        ],
        "summary": "Get Field Workspace",
        "operationId": "get_field_workspace_api_admin_field_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/FieldWorkspace"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/field/discovery": {
      "put": {
        "tags": [
          "field"
        ],
        "summary": "Set Field Discovery",
        "operationId": "set_field_discovery_api_admin_field_discovery_put",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/DiscoverySetting"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/DiscoveryState"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/admin/field/{hike_id}/replay-test": {
      "post": {
        "tags": [
          "field"
        ],
        "summary": "Test Replay Hike",
        "operationId": "test_replay_hike_api_admin_field__hike_id__replay_test_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/FieldTest"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/field/{hike_id}/start": {
      "post": {
        "tags": [
          "field"
        ],
        "summary": "Start Field Hike",
        "operationId": "start_field_hike_api_admin_field__hike_id__start_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/StartFieldHike"
              }
            }
          }
        },
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/field/{hike_id}/finish": {
      "post": {
        "tags": [
          "field"
        ],
        "summary": "Finish Field Hike",
        "operationId": "finish_field_hike_api_admin_field__hike_id__finish_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/FinishFieldHike"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/FinishedFieldHike"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/field/{hike_id}/nights/detect": {
      "post": {
        "tags": [
          "field"
        ],
        "summary": "Detect Field Night",
        "operationId": "detect_field_night_api_admin_field__hike_id__nights_detect_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    },
    "/api/admin/field/{hike_id}/nights/{night_id}/pois": {
      "get": {
        "tags": [
          "field"
        ],
        "summary": "Get Field Pois",
        "operationId": "get_field_pois_api_admin_field__hike_id__nights__night_id__pois_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "night_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Night Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/FieldPoi"
                  },
                  "title": "Response Get Field Pois Api Admin Field  Hike Id  Nights  Night Id  Pois Get"
                }
              }
            }
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        },
        "x-admin-only": true
      }
    },
    "/api/admin/field/{hike_id}/nights/{night_id}": {
      "put": {
        "tags": [
          "field"
        ],
        "summary": "Save Field Night",
        "operationId": "save_field_night_api_admin_field__hike_id__nights__night_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "night_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Night Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/FieldNightReview"
              }
            }
          }
        },
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      },
      "delete": {
        "tags": [
          "field"
        ],
        "summary": "Reject Field Night",
        "operationId": "reject_field_night_api_admin_field__hike_id__nights__night_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "hike_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Hike Id"
            }
          },
          {
            "name": "night_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Night Id"
            }
          },
          {
            "name": "revision",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Revision"
            }
          }
        ],
        "responses": {
          "204": {
            "description": "Successful Response"
          },
          "422": {
            "description": "Validation Error",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HTTPValidationError"
                }
              }
            }
          },
          "401": {
            "description": "Missing or invalid Bearer token"
          },
          "503": {
            "description": "API write access is not configured"
          }
        }
      }
    }
  },
  "components": {
    "schemas": {
      "AboutDraftPageContent": {
        "properties": {
          "eyebrow": {
            "type": "string",
            "maxLength": 200,
            "title": "Eyebrow",
            "default": ""
          },
          "title": {
            "type": "string",
            "maxLength": 300,
            "title": "Title",
            "default": ""
          },
          "introduction": {
            "type": "string",
            "maxLength": 3000,
            "title": "Introduction",
            "default": ""
          },
          "body_markdown": {
            "type": "string",
            "maxLength": 100_000,
            "title": "Body Markdown",
            "default": ""
          },
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "about"
            ]
          },
          "portrait_alt": {
            "type": "string",
            "maxLength": 500,
            "title": "Portrait Alt",
            "default": ""
          },
          "caption": {
            "type": "string",
            "maxLength": 1000,
            "title": "Caption",
            "default": ""
          },
          "aside_title": {
            "type": "string",
            "maxLength": 300,
            "title": "Aside Title",
            "default": ""
          },
          "aside_text": {
            "type": "string",
            "maxLength": 3000,
            "title": "Aside Text",
            "default": ""
          },
          "cta_title": {
            "type": "string",
            "maxLength": 300,
            "title": "Cta Title",
            "default": ""
          },
          "cta_text": {
            "type": "string",
            "maxLength": 3000,
            "title": "Cta Text",
            "default": ""
          },
          "cta": {
            "type": "string",
            "maxLength": 200,
            "title": "Cta",
            "default": ""
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type"
        ],
        "title": "AboutDraftPageContent"
      },
      "AboutPageContent": {
        "properties": {
          "eyebrow": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Eyebrow"
          },
          "title": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Title"
          },
          "introduction": {
            "type": "string",
            "maxLength": 3000,
            "minLength": 1,
            "title": "Introduction"
          },
          "body_markdown": {
            "type": "string",
            "maxLength": 100_000,
            "minLength": 1,
            "title": "Body Markdown"
          },
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "about"
            ]
          },
          "portrait_alt": {
            "type": "string",
            "maxLength": 500,
            "minLength": 1,
            "title": "Portrait Alt"
          },
          "caption": {
            "type": "string",
            "maxLength": 1000,
            "title": "Caption"
          },
          "aside_title": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Aside Title"
          },
          "aside_text": {
            "type": "string",
            "maxLength": 3000,
            "minLength": 1,
            "title": "Aside Text"
          },
          "cta_title": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Cta Title"
          },
          "cta_text": {
            "type": "string",
            "maxLength": 3000,
            "minLength": 1,
            "title": "Cta Text"
          },
          "cta": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Cta"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "eyebrow",
          "title",
          "introduction",
          "body_markdown",
          "type",
          "portrait_alt",
          "caption",
          "aside_title",
          "aside_text",
          "cta_title",
          "cta_text",
          "cta"
        ],
        "title": "AboutPageContent"
      },
      "AccommodationType": {
        "type": "string",
        "enum": [
          "tent",
          "shelter",
          "wilderness_hut",
          "rental_wilderness_hut",
          "mountain_hut",
          "other_paid_accommodation"
        ],
        "title": "AccommodationType"
      },
      "AchievementEnglish": {
        "properties": {
          "title": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Title"
          },
          "description": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Description"
          }
        },
        "type": "object",
        "required": [
          "title"
        ],
        "title": "AchievementEnglish"
      },
      "AchievementIcon": {
        "type": "string",
        "enum": [
          "backpack",
          "trophy",
          "distance",
          "mountain",
          "compass",
          "tent",
          "arctic"
        ],
        "title": "AchievementIcon"
      },
      "AchievementRead": {
        "properties": {
          "title": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Title"
          },
          "description": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Description"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "hike_id": {
            "type": "string",
            "format": "uuid",
            "title": "Hike Id"
          },
          "icon": {
            "$ref": "#/components/schemas/AchievementIcon"
          },
          "sort_order": {
            "type": "integer",
            "title": "Sort Order"
          },
          "translation": {
            "$ref": "#/components/schemas/TranslationMetadata"
          }
        },
        "type": "object",
        "required": [
          "title",
          "id",
          "hike_id",
          "icon",
          "sort_order",
          "translation"
        ],
        "title": "AchievementRead"
      },
      "AchievementWrite": {
        "properties": {
          "hike_id": {
            "type": "string",
            "format": "uuid",
            "title": "Hike Id"
          },
          "icon": {
            "$ref": "#/components/schemas/AchievementIcon"
          },
          "sort_order": {
            "type": "integer",
            "minimum": 0,
            "title": "Sort Order",
            "default": 0
          },
          "english": {
            "$ref": "#/components/schemas/AchievementEnglish"
          }
        },
        "type": "object",
        "required": [
          "hike_id",
          "icon",
          "english"
        ],
        "title": "AchievementWrite"
      },
      "AdminListItem": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Title"
          },
          "context": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Context"
          },
          "status": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Status"
          },
          "published": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Published"
          },
          "start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start At"
          },
          "end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "End At"
          },
          "relations": {
            "items": {
              "$ref": "#/components/schemas/ListingRelation"
            },
            "type": "array",
            "title": "Relations",
            "default": []
          },
          "time_zone": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Time Zone"
          },
          "distance_km": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Distance Km"
          },
          "direction": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Direction"
          },
          "can_delete": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Can Delete"
          },
          "thumbnail_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Thumbnail Url"
          }
        },
        "type": "object",
        "required": [
          "id",
          "title"
        ],
        "title": "AdminListItem"
      },
      "AdminLocationRow": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "kind": {
            "$ref": "#/components/schemas/LocationKind"
          },
          "country_codes": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Country Codes"
          },
          "regions": {
            "items": {
              "$ref": "#/components/schemas/NamedLocationLink"
            },
            "type": "array",
            "title": "Regions"
          },
          "hike_count": {
            "type": "integer",
            "title": "Hike Count",
            "default": 0
          },
          "track_collection_count": {
            "type": "integer",
            "title": "Track Collection Count",
            "default": 0
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "kind"
        ],
        "title": "AdminLocationRow"
      },
      "AdminStageRead": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "pending",
              "completed",
              "skipped"
            ],
            "title": "Status"
          },
          "completion_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion Date"
          },
          "completion_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion At"
          },
          "track_id": {
            "type": "string",
            "format": "uuid",
            "title": "Track Id"
          },
          "number": {
            "type": "string",
            "title": "Number"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "start": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start"
          },
          "end": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          },
          "distance_metres": {
            "type": "number",
            "title": "Distance Metres"
          },
          "ascent_metres": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent Metres"
          },
          "descent_metres": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Descent Metres"
          },
          "first_line": {
            "type": "integer",
            "title": "First Line"
          },
          "last_line": {
            "type": "integer",
            "title": "Last Line"
          },
          "automatic_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Automatic Date"
          },
          "override": {
            "$ref": "#/components/schemas/StageOverride"
          }
        },
        "type": "object",
        "required": [
          "status",
          "track_id",
          "number",
          "start",
          "end",
          "distance_metres",
          "ascent_metres",
          "descent_metres",
          "first_line",
          "last_line",
          "override"
        ],
        "title": "AdminStageRead"
      },
      "ArcticCirclePosition": {
        "type": "string",
        "enum": [
          "south",
          "crosses",
          "north"
        ],
        "title": "ArcticCirclePosition"
      },
      "CollectionReview": {
        "properties": {
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "source_revision": {
            "type": "string",
            "title": "Source Revision"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "direction": {
            "type": "string",
            "enum": [
              "forward",
              "backward"
            ],
            "title": "Direction"
          },
          "staged": {
            "type": "boolean",
            "title": "Staged"
          },
          "stages": {
            "items": {
              "$ref": "#/components/schemas/StageReview"
            },
            "type": "array",
            "title": "Stages"
          },
          "errors": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Errors"
          }
        },
        "type": "object",
        "required": [
          "revision",
          "source_revision",
          "id",
          "name",
          "direction",
          "staged",
          "stages",
          "errors"
        ],
        "title": "CollectionReview"
      },
      "CollectionStage": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "stage": {
            "type": "string",
            "title": "Stage"
          },
          "start": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start"
          },
          "end": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "stage",
          "start",
          "end"
        ],
        "title": "CollectionStage"
      },
      "CompletionPreview": {
        "properties": {
          "end_at": {
            "type": "string",
            "format": "date-time",
            "title": "End At"
          },
          "retained_points": {
            "type": "integer",
            "title": "Retained Points"
          }
        },
        "type": "object",
        "required": [
          "end_at",
          "retained_points"
        ],
        "title": "CompletionPreview"
      },
      "ConnectionTestRequest": {
        "properties": {
          "configuration_revision": {
            "type": "string",
            "title": "Configuration Revision"
          }
        },
        "type": "object",
        "required": [
          "configuration_revision"
        ],
        "title": "ConnectionTestRequest"
      },
      "Direction": {
        "type": "string",
        "enum": [
          "northbound",
          "southbound",
          "eastbound",
          "westbound",
          "clockwise",
          "counterclockwise"
        ],
        "title": "Direction"
      },
      "DiscoveryBounds": {
        "properties": {
          "south": {
            "type": "number",
            "maximum": 90,
            "minimum": -90,
            "title": "South"
          },
          "north": {
            "type": "number",
            "maximum": 90,
            "minimum": -90,
            "title": "North"
          },
          "west": {
            "type": "number",
            "maximum": 180,
            "minimum": -180,
            "title": "West"
          },
          "east": {
            "type": "number",
            "maximum": 180,
            "minimum": -180,
            "title": "East"
          }
        },
        "type": "object",
        "required": [
          "south",
          "north",
          "west",
          "east"
        ],
        "title": "DiscoveryBounds"
      },
      "DiscoverySetting": {
        "properties": {
          "armed": {
            "type": "boolean",
            "title": "Armed"
          },
          "expected_armed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected Armed At"
          },
          "configuration_revision": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Revision"
          }
        },
        "type": "object",
        "required": [
          "armed"
        ],
        "title": "DiscoverySetting"
      },
      "DiscoveryState": {
        "properties": {
          "ongoing": {
            "type": "boolean",
            "title": "Ongoing"
          },
          "armed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Armed At"
          },
          "can_arm": {
            "type": "boolean",
            "title": "Can Arm"
          }
        },
        "type": "object",
        "required": [
          "ongoing",
          "armed_at",
          "can_arm"
        ],
        "title": "DiscoveryState"
      },
      "EquipmentCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "equipment"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "EquipmentCard"
      },
      "FieldChange": {
        "properties": {
          "path": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "maxItems": 12,
            "minItems": 1,
            "title": "Path"
          },
          "before": {
            "$ref": "#/components/schemas/JsonValue"
          },
          "value": {
            "$ref": "#/components/schemas/JsonValue"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "path",
          "before",
          "value"
        ],
        "title": "FieldChange"
      },
      "FieldHikingProgress": {
        "properties": {
          "first_recorded_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "First Recorded At"
          },
          "latest_recorded_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Latest Recorded At"
          },
          "average_metres_per_day": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Average Metres Per Day"
          },
          "walking_metres_per_hour": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Walking Metres Per Hour"
          },
          "current_walking_metres_per_hour": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Current Walking Metres Per Hour"
          },
          "tracking_interval_minutes": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking Interval Minutes"
          },
          "completed": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completed"
          },
          "remaining": {
            "type": "number",
            "title": "Remaining"
          }
        },
        "type": "object",
        "required": [
          "first_recorded_at",
          "latest_recorded_at",
          "average_metres_per_day",
          "walking_metres_per_hour",
          "current_walking_metres_per_hour",
          "tracking_interval_minutes",
          "completed",
          "remaining"
        ],
        "title": "FieldHikingProgress"
      },
      "FieldNight": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "number": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Number"
          },
          "date": {
            "type": "string",
            "format": "date",
            "title": "Date"
          },
          "confirmed": {
            "type": "boolean",
            "title": "Confirmed"
          },
          "attention": {
            "type": "boolean",
            "title": "Attention"
          },
          "ongoing": {
            "type": "boolean",
            "title": "Ongoing"
          },
          "arrival_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Arrival At"
          },
          "departure_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Departure At"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "has_detection_location": {
            "type": "boolean",
            "title": "Has Detection Location"
          }
        },
        "type": "object",
        "required": [
          "id",
          "revision",
          "number",
          "date",
          "confirmed",
          "attention",
          "ongoing",
          "arrival_at",
          "departure_at",
          "accommodation_type",
          "name",
          "has_detection_location"
        ],
        "title": "FieldNight"
      },
      "FieldNightReview": {
        "properties": {
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "snap": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/SnapToPoi"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "revision",
          "accommodation_type"
        ],
        "title": "FieldNightReview"
      },
      "FieldPoi": {
        "properties": {
          "latitude": {
            "type": "number",
            "title": "Latitude"
          },
          "longitude": {
            "type": "number",
            "title": "Longitude"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "distance_metres": {
            "type": "number",
            "title": "Distance Metres"
          },
          "location_status": {
            "$ref": "#/components/schemas/LocationStatus"
          },
          "automatic": {
            "type": "boolean",
            "title": "Automatic"
          }
        },
        "type": "object",
        "required": [
          "latitude",
          "longitude",
          "name",
          "accommodation_type",
          "distance_metres",
          "location_status",
          "automatic"
        ],
        "title": "FieldPoi"
      },
      "FieldStage": {
        "properties": {
          "ordinal": {
            "type": "integer",
            "title": "Ordinal"
          },
          "number": {
            "type": "string",
            "title": "Number"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "start": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start"
          },
          "end": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          }
        },
        "type": "object",
        "required": [
          "ordinal",
          "number",
          "name",
          "start",
          "end"
        ],
        "title": "FieldStage"
      },
      "FieldStageSummary": {
        "properties": {
          "completed": {
            "type": "integer",
            "title": "Completed"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "current": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldStage"
              },
              {
                "type": "null"
              }
            ]
          },
          "recorded_km": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Recorded Km"
          },
          "planned_km": {
            "type": "number",
            "title": "Planned Km"
          }
        },
        "type": "object",
        "required": [
          "completed",
          "total",
          "current",
          "recorded_km",
          "planned_km"
        ],
        "title": "FieldStageSummary"
      },
      "FieldTest": {
        "properties": {
          "result": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/MapShareConnection"
              },
              {
                "type": "null"
              }
            ]
          },
          "valid_until": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Valid Until"
          }
        },
        "type": "object",
        "title": "FieldTest"
      },
      "FieldTracking": {
        "properties": {
          "polling_health": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PollingHealth"
              },
              {
                "type": "null"
              }
            ]
          },
          "poll_error": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Poll Error"
          },
          "last_point": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Point"
          },
          "interval_minutes": {
            "type": "integer",
            "title": "Interval Minutes"
          }
        },
        "type": "object",
        "required": [
          "polling_health",
          "poll_error",
          "last_point",
          "interval_minutes"
        ],
        "title": "FieldTracking"
      },
      "FieldWorkspace": {
        "properties": {
          "ongoing": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/OngoingFieldHike"
              },
              {
                "type": "null"
              }
            ]
          },
          "planned": {
            "items": {
              "$ref": "#/components/schemas/PlannedFieldHike"
            },
            "type": "array",
            "title": "Planned",
            "default": []
          },
          "discovery": {
            "$ref": "#/components/schemas/DiscoveryState"
          },
          "test": {
            "$ref": "#/components/schemas/FieldTest"
          },
          "configuration_revision": {
            "type": "string",
            "title": "Configuration Revision"
          },
          "connection_revision": {
            "type": "string",
            "title": "Connection Revision"
          }
        },
        "type": "object",
        "required": [
          "discovery",
          "test",
          "configuration_revision",
          "connection_revision"
        ],
        "title": "FieldWorkspace"
      },
      "FinishFieldHike": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "completed",
              "aborted"
            ],
            "title": "Status"
          }
        },
        "type": "object",
        "required": [
          "status"
        ],
        "title": "FinishFieldHike"
      },
      "FinishedFieldHike": {
        "properties": {
          "final_mapshare_error": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Final Mapshare Error"
          }
        },
        "type": "object",
        "required": [
          "final_mapshare_error"
        ],
        "title": "FinishedFieldHike"
      },
      "GpxCollectionCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "gpx_collection"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "GpxCollectionCard"
      },
      "HTTPValidationError": {
        "properties": {
          "detail": {
            "items": {
              "$ref": "#/components/schemas/ValidationError"
            },
            "type": "array",
            "title": "Detail"
          }
        },
        "type": "object",
        "title": "HTTPValidationError"
      },
      "HealthUnavailable": {
        "properties": {
          "detail": {
            "type": "string",
            "title": "Detail"
          }
        },
        "type": "object",
        "required": [
          "detail"
        ],
        "title": "HealthUnavailable",
        "description": "Error response when the database cannot be reached."
      },
      "HikeCoverSources": {
        "properties": {
          "full": {
            "type": "string",
            "title": "Full"
          },
          "desktop": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Desktop"
          },
          "wide": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Wide"
          },
          "mobile": {
            "type": "string",
            "title": "Mobile"
          },
          "card": {
            "type": "string",
            "title": "Card"
          }
        },
        "type": "object",
        "required": [
          "full",
          "mobile",
          "card"
        ],
        "title": "HikeCoverSources"
      },
      "HikeDiscoveryRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "translations": {
            "items": {
              "$ref": "#/components/schemas/HikeSlugRead"
            },
            "type": "array",
            "title": "Translations"
          }
        },
        "type": "object",
        "required": [
          "id",
          "translations"
        ],
        "title": "HikeDiscoveryRead"
      },
      "HikeEnglishContent": {
        "properties": {
          "geographic_label": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ],
            "title": "Geographic Label"
          },
          "title": {
            "type": "string",
            "maxLength": 240,
            "minLength": 1,
            "title": "Title"
          },
          "tagline": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 500
              },
              {
                "type": "null"
              }
            ],
            "title": "Tagline"
          },
          "summary_markdown": {
            "type": "string",
            "title": "Summary Markdown",
            "default": ""
          },
          "description_markdown": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Description Markdown"
          }
        },
        "type": "object",
        "required": [
          "title"
        ],
        "title": "HikeEnglishContent"
      },
      "HikeGeographicLabelContent": {
        "properties": {
          "geographic_label": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ],
            "title": "Geographic Label"
          }
        },
        "type": "object",
        "title": "HikeGeographicLabelContent"
      },
      "HikeGeographicLabelRead": {
        "properties": {
          "geographic_label": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ],
            "title": "Geographic Label"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "translation": {
            "$ref": "#/components/schemas/TranslationMetadata"
          }
        },
        "type": "object",
        "required": [
          "id",
          "translation"
        ],
        "title": "HikeGeographicLabelRead"
      },
      "HikeImport": {
        "properties": {
          "use_recorded_route": {
            "type": "boolean",
            "title": "Use Recorded Route",
            "default": false
          },
          "confirm_template_replacement": {
            "type": "boolean",
            "title": "Confirm Template Replacement",
            "description": "Acknowledge that replacing the template clears all stage results.",
            "default": false
          },
          "time_zone": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 64
              },
              {
                "type": "null"
              }
            ],
            "title": "Time Zone"
          },
          "request_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Request Id"
          },
          "title": {
            "type": "string",
            "maxLength": 240,
            "title": "Title",
            "default": ""
          },
          "status": {
            "type": "string",
            "enum": [
              "planned",
              "completed"
            ],
            "title": "Status",
            "default": "planned"
          },
          "files": {
            "items": {
              "$ref": "#/components/schemas/ImportFile"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Files"
          },
          "collection_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Collection Id"
          },
          "route_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Route Ids"
          },
          "location_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Id"
          },
          "location_name": {
            "type": "string",
            "maxLength": 200,
            "title": "Location Name",
            "default": ""
          }
        },
        "type": "object",
        "title": "HikeImport"
      },
      "HikeLocalizedRead": {
        "properties": {
          "locale": {
            "type": "string",
            "title": "Locale"
          },
          "title": {
            "type": "string",
            "title": "Title"
          },
          "tagline": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tagline"
          },
          "summary_markdown": {
            "type": "string",
            "title": "Summary Markdown"
          },
          "description_markdown": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Description Markdown"
          },
          "geographic_label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Geographic Label"
          },
          "slug": {
            "type": "string",
            "title": "Slug"
          },
          "review_status": {
            "$ref": "#/components/schemas/TranslationReviewStatus"
          },
          "is_outdated": {
            "type": "boolean",
            "title": "Is Outdated"
          }
        },
        "type": "object",
        "required": [
          "locale",
          "title",
          "tagline",
          "summary_markdown",
          "description_markdown",
          "slug",
          "review_status",
          "is_outdated"
        ],
        "title": "HikeLocalizedRead"
      },
      "HikeNeighborRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "type": "string",
            "title": "Title"
          },
          "slug": {
            "type": "string",
            "title": "Slug"
          }
        },
        "type": "object",
        "required": [
          "id",
          "title",
          "slug"
        ],
        "title": "HikeNeighborRead"
      },
      "HikeNeighborsRead": {
        "properties": {
          "previous": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeNeighborRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "next": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeNeighborRead"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "previous",
          "next"
        ],
        "title": "HikeNeighborsRead"
      },
      "HikeRead": {
        "properties": {
          "stop_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Latitude",
            "description": "Stopping latitude for an aborted hike. Clear both stopping coordinates to remove it."
          },
          "stop_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Longitude",
            "description": "Stopping longitude; projected onto the selected GPX route during generation."
          },
          "stop_stage": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 40,
                "minLength": 1,
                "pattern": "^\\d+(?:[A-Za-z]+|(?:\\.\\d+)+)?$"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Stage",
            "description": "Optional GPX stage label, such as 11 or 11B, to disambiguate nearby stages."
          },
          "start_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Latitude"
          },
          "start_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Longitude"
          },
          "end_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "End Latitude"
          },
          "end_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "End Longitude"
          },
          "direction": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Direction"
              },
              {
                "type": "null"
              }
            ]
          },
          "route_scope": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteScope"
              },
              {
                "type": "null"
              }
            ]
          },
          "is_loop": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is Loop"
          },
          "named_route_name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 200,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Named Route Name"
          },
          "named_route_url": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 2048,
                "minLength": 1,
                "format": "uri"
              },
              {
                "type": "null"
              }
            ],
            "title": "Named Route Url"
          },
          "start_stage": {
            "anyOf": [
              {
                "type": "integer",
                "exclusiveMinimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Stage"
          },
          "end_stage": {
            "anyOf": [
              {
                "type": "integer",
                "exclusiveMinimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "End Stage"
          },
          "final_mapshare_error": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Final Mapshare Error"
          },
          "publication_revision": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Publication Revision"
          },
          "published": {
            "type": "boolean",
            "title": "Published",
            "default": true
          },
          "time_zone": {
            "type": "string",
            "title": "Time Zone"
          },
          "overnights": {
            "items": {
              "$ref": "#/components/schemas/OvernightTotal"
            },
            "type": "array",
            "title": "Overnights"
          },
          "track_collection_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Track Collection Id"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "english_title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "English Title"
          },
          "has_geographic_label": {
            "type": "boolean",
            "title": "Has Geographic Label",
            "default": false
          },
          "location": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/LocationRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "status": {
            "$ref": "#/components/schemas/HikeStatus"
          },
          "planned_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned Start At"
          },
          "planned_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned End At"
          },
          "actual_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual Start At"
          },
          "actual_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual End At"
          },
          "distance_km": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Distance Km"
          },
          "ascent_m": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent M"
          },
          "start_point": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Point"
          },
          "end_point": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Point"
          },
          "duration_days": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duration Days"
          },
          "image_revision": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Image Revision"
          },
          "cover_image_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Cover Image Url"
          },
          "cover_sources": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeCoverSources"
              },
              {
                "type": "null"
              }
            ]
          },
          "translation": {
            "$ref": "#/components/schemas/HikeLocalizedRead"
          },
          "available_translations": {
            "items": {
              "$ref": "#/components/schemas/HikeSlugRead"
            },
            "type": "array",
            "title": "Available Translations"
          },
          "cards": {
            "items": {
              "oneOf": [
                {
                  "$ref": "#/components/schemas/RouteCard"
                },
                {
                  "$ref": "#/components/schemas/GpxCollectionCard"
                },
                {
                  "$ref": "#/components/schemas/ProgressCard"
                },
                {
                  "$ref": "#/components/schemas/EquipmentCard"
                },
                {
                  "$ref": "#/components/schemas/SocialFeedCard"
                },
                {
                  "$ref": "#/components/schemas/YouTubeVideoCard"
                }
              ],
              "discriminator": {
                "propertyName": "type",
                "mapping": {
                  "equipment": "#/components/schemas/EquipmentCard",
                  "gpx_collection": "#/components/schemas/GpxCollectionCard",
                  "progress": "#/components/schemas/ProgressCard",
                  "route": "#/components/schemas/RouteCard",
                  "social_feed": "#/components/schemas/SocialFeedCard",
                  "youtube_video": "#/components/schemas/YouTubeVideoCard"
                }
              }
            },
            "type": "array",
            "title": "Cards"
          },
          "live_tracking": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/LivePositionCard"
              },
              {
                "type": "null"
              }
            ]
          },
          "mapshare_url": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 2083,
                "minLength": 1,
                "format": "uri"
              },
              {
                "type": "null"
              }
            ],
            "title": "Mapshare Url"
          },
          "mapshare_password": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Mapshare Password"
          },
          "achievements": {
            "items": {
              "$ref": "#/components/schemas/AchievementRead"
            },
            "type": "array",
            "title": "Achievements"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "title": "Created At"
          },
          "updated_at": {
            "type": "string",
            "format": "date-time",
            "title": "Updated At"
          }
        },
        "type": "object",
        "required": [
          "time_zone",
          "id",
          "english_title",
          "location",
          "status",
          "planned_start_at",
          "planned_end_at",
          "actual_start_at",
          "actual_end_at",
          "distance_km",
          "ascent_m",
          "start_point",
          "end_point",
          "duration_days",
          "cover_image_url",
          "translation",
          "available_translations",
          "cards",
          "achievements",
          "created_at",
          "updated_at"
        ],
        "title": "HikeRead"
      },
      "HikeSlugRead": {
        "properties": {
          "locale": {
            "type": "string",
            "title": "Locale"
          },
          "slug": {
            "type": "string",
            "title": "Slug"
          }
        },
        "type": "object",
        "required": [
          "locale",
          "slug"
        ],
        "title": "HikeSlugRead"
      },
      "HikeSourceImport": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "observations": {
            "items": {
              "$ref": "#/components/schemas/ObservationImport"
            },
            "type": "array",
            "title": "Observations"
          },
          "template_applied": {
            "type": "boolean",
            "title": "Template Applied",
            "default": false
          },
          "duplicate_submission": {
            "type": "boolean",
            "title": "Duplicate Submission",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "id"
        ],
        "title": "HikeSourceImport"
      },
      "HikeStatus": {
        "type": "string",
        "enum": [
          "planned",
          "ongoing",
          "completed",
          "aborted"
        ],
        "title": "HikeStatus"
      },
      "HikeSummaryRead": {
        "properties": {
          "published": {
            "type": "boolean",
            "title": "Published",
            "default": true
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "location": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/LocationRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "status": {
            "$ref": "#/components/schemas/HikeStatus"
          },
          "planned_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned Start At"
          },
          "planned_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned End At"
          },
          "actual_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual Start At"
          },
          "actual_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual End At"
          },
          "distance_km": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Distance Km"
          },
          "ascent_m": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent M"
          },
          "start_point": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Point"
          },
          "end_point": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Point"
          },
          "duration_days": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duration Days"
          },
          "cover_image_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Cover Image Url"
          },
          "cover_sources": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeCoverSources"
              },
              {
                "type": "null"
              }
            ]
          },
          "translation": {
            "$ref": "#/components/schemas/HikeLocalizedRead"
          }
        },
        "type": "object",
        "required": [
          "id",
          "location",
          "status",
          "planned_start_at",
          "planned_end_at",
          "actual_start_at",
          "actual_end_at",
          "distance_km",
          "ascent_m",
          "start_point",
          "end_point",
          "duration_days",
          "cover_image_url",
          "translation"
        ],
        "title": "HikeSummaryRead"
      },
      "HikeWrite": {
        "properties": {
          "stop_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Latitude",
            "description": "Stopping latitude for an aborted hike. Clear both stopping coordinates to remove it."
          },
          "stop_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Longitude",
            "description": "Stopping longitude; projected onto the selected GPX route during generation."
          },
          "stop_stage": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 40,
                "minLength": 1,
                "pattern": "^\\d+(?:[A-Za-z]+|(?:\\.\\d+)+)?$"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Stage",
            "description": "Optional GPX stage label, such as 11 or 11B, to disambiguate nearby stages."
          },
          "start_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Latitude"
          },
          "start_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Longitude"
          },
          "end_latitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 90,
                "minimum": -90
              },
              {
                "type": "null"
              }
            ],
            "title": "End Latitude"
          },
          "end_longitude": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 180,
                "minimum": -180
              },
              {
                "type": "null"
              }
            ],
            "title": "End Longitude"
          },
          "direction": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Direction"
              },
              {
                "type": "null"
              }
            ]
          },
          "route_scope": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteScope"
              },
              {
                "type": "null"
              }
            ]
          },
          "is_loop": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is Loop"
          },
          "named_route_name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 200,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Named Route Name"
          },
          "named_route_url": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 2048,
                "minLength": 1,
                "format": "uri"
              },
              {
                "type": "null"
              }
            ],
            "title": "Named Route Url"
          },
          "start_stage": {
            "anyOf": [
              {
                "type": "integer",
                "exclusiveMinimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Stage"
          },
          "end_stage": {
            "anyOf": [
              {
                "type": "integer",
                "exclusiveMinimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "End Stage"
          },
          "time_zone": {
            "type": "string",
            "maxLength": 64,
            "minLength": 1,
            "title": "Time Zone",
            "default": "Europe/Stockholm"
          },
          "track_collection_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Track Collection Id"
          },
          "location_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Id"
          },
          "status": {
            "$ref": "#/components/schemas/HikeStatus",
            "default": "planned"
          },
          "planned_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned Start At"
          },
          "planned_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned End At"
          },
          "actual_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual Start At"
          },
          "actual_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Actual End At"
          },
          "distance_km": {
            "anyOf": [
              {
                "type": "number",
                "maximum": 999_999.99,
                "minimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "Distance Km"
          },
          "ascent_m": {
            "anyOf": [
              {
                "type": "integer",
                "minimum": 0
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent M"
          },
          "start_point": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Point"
          },
          "end_point": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "End Point"
          },
          "english": {
            "$ref": "#/components/schemas/HikeEnglishContent"
          },
          "cards": {
            "items": {
              "oneOf": [
                {
                  "$ref": "#/components/schemas/RouteCard"
                },
                {
                  "$ref": "#/components/schemas/GpxCollectionCard"
                },
                {
                  "$ref": "#/components/schemas/ProgressCard"
                },
                {
                  "$ref": "#/components/schemas/EquipmentCard"
                },
                {
                  "$ref": "#/components/schemas/SocialFeedCard"
                },
                {
                  "$ref": "#/components/schemas/YouTubeVideoCard"
                }
              ],
              "discriminator": {
                "propertyName": "type",
                "mapping": {
                  "equipment": "#/components/schemas/EquipmentCard",
                  "gpx_collection": "#/components/schemas/GpxCollectionCard",
                  "progress": "#/components/schemas/ProgressCard",
                  "route": "#/components/schemas/RouteCard",
                  "social_feed": "#/components/schemas/SocialFeedCard",
                  "youtube_video": "#/components/schemas/YouTubeVideoCard"
                }
              }
            },
            "type": "array",
            "title": "Cards",
            "description": "At most one information card of each type per hike.",
            "x-unique-by": "type"
          }
        },
        "type": "object",
        "required": [
          "english"
        ],
        "title": "HikeWrite"
      },
      "ImportFile": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 300,
            "title": "Name"
          },
          "role": {
            "type": "string",
            "enum": [
              "planning",
              "recorded",
              "mapshare"
            ],
            "title": "Role"
          },
          "archive": {
            "type": "boolean",
            "title": "Archive",
            "default": false
          },
          "content": {
            "type": "string",
            "maxLength": 46_666_668,
            "title": "Content"
          }
        },
        "type": "object",
        "required": [
          "name",
          "role",
          "content"
        ],
        "title": "ImportFile"
      },
      "ImportedHike": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          }
        },
        "type": "object",
        "required": [
          "id"
        ],
        "title": "ImportedHike"
      },
      "InformationStatus": {
        "type": "string",
        "enum": [
          "unknown",
          "known"
        ],
        "title": "InformationStatus"
      },
      "JsonValue": {},
      "ListingRelation": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "entity": {
            "type": "string",
            "enum": [
              "hike",
              "trail",
              "hikingArea",
              "trackCollection"
            ],
            "title": "Entity"
          },
          "role": {
            "type": "string",
            "enum": [
              "location",
              "owner",
              "selected",
              "stages",
              "member",
              "owned"
            ],
            "title": "Role"
          },
          "countries": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Countries",
            "default": []
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "entity",
          "role"
        ],
        "title": "ListingRelation"
      },
      "LivePositionCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "live_position"
            ]
          },
          "state": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "title": "State"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "state"
        ],
        "title": "LivePositionCard"
      },
      "LocationEnglish": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "season_note": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Season Note"
          },
          "overnight_restrictions_note": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Overnight Restrictions Note"
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "LocationEnglish"
      },
      "LocationKind": {
        "type": "string",
        "enum": [
          "trail",
          "area"
        ],
        "title": "LocationKind"
      },
      "LocationRead": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "season_note": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Season Note"
          },
          "overnight_restrictions_note": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Overnight Restrictions Note"
          },
          "discovery_bounds": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/DiscoveryBounds"
              },
              {
                "type": "null"
              }
            ]
          },
          "published": {
            "type": "boolean",
            "title": "Published",
            "default": true
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "kind": {
            "$ref": "#/components/schemas/LocationKind"
          },
          "official_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Official Url"
          },
          "image_revision": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Image Revision"
          },
          "logo_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Logo Url"
          },
          "waymarking": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Waymarking"
              },
              {
                "type": "null"
              }
            ]
          },
          "is_loop": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is Loop"
          },
          "is_national_park": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is National Park"
          },
          "boat_connection_required": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Boat Connection Required"
          },
          "arctic_circle_position": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/ArcticCirclePosition"
              },
              {
                "type": "null"
              }
            ]
          },
          "information_checked_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Information Checked At"
          },
          "country_codes": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Country Codes"
          },
          "terrains": {
            "items": {
              "$ref": "#/components/schemas/TrailType"
            },
            "type": "array",
            "title": "Terrains"
          },
          "regions": {
            "items": {
              "$ref": "#/components/schemas/RegionRead"
            },
            "type": "array",
            "title": "Regions"
          },
          "hiking_months": {
            "anyOf": [
              {
                "items": {
                  "type": "integer"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hiking Months"
          },
          "water_sources_status": {
            "$ref": "#/components/schemas/InformationStatus"
          },
          "water_sources": {
            "items": {
              "$ref": "#/components/schemas/WaterSourceType"
            },
            "type": "array",
            "title": "Water Sources"
          },
          "overnight_options_status": {
            "$ref": "#/components/schemas/InformationStatus"
          },
          "overnight_options": {
            "items": {
              "$ref": "#/components/schemas/AccommodationType"
            },
            "type": "array",
            "title": "Overnight Options"
          },
          "overnight_restrictions_status": {
            "$ref": "#/components/schemas/InformationStatus"
          },
          "overnight_restrictions": {
            "items": {
              "$ref": "#/components/schemas/RestrictionType"
            },
            "type": "array",
            "title": "Overnight Restrictions"
          },
          "ratings": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RatingWrite"
              },
              {
                "type": "null"
              }
            ]
          },
          "translation": {
            "$ref": "#/components/schemas/TranslationMetadata"
          }
        },
        "type": "object",
        "required": [
          "name",
          "id",
          "kind",
          "official_url",
          "logo_url",
          "waymarking",
          "is_loop",
          "is_national_park",
          "boat_connection_required",
          "arctic_circle_position",
          "information_checked_at",
          "country_codes",
          "terrains",
          "regions",
          "hiking_months",
          "water_sources_status",
          "water_sources",
          "overnight_options_status",
          "overnight_options",
          "overnight_restrictions_status",
          "overnight_restrictions",
          "ratings",
          "translation"
        ],
        "title": "LocationRead"
      },
      "LocationStatus": {
        "type": "string",
        "enum": [
          "land",
          "water",
          "unverified"
        ]
      },
      "LocationWrite": {
        "properties": {
          "kind": {
            "$ref": "#/components/schemas/LocationKind",
            "default": "trail"
          },
          "discovery_bounds": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/DiscoveryBounds"
              },
              {
                "type": "null"
              }
            ]
          },
          "english": {
            "$ref": "#/components/schemas/LocationEnglish"
          },
          "official_url": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 2083,
                "minLength": 1,
                "format": "uri"
              },
              {
                "type": "null"
              }
            ],
            "title": "Official Url"
          },
          "waymarking": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Waymarking"
              },
              {
                "type": "null"
              }
            ]
          },
          "is_loop": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is Loop"
          },
          "is_national_park": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Is National Park"
          },
          "boat_connection_required": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Boat Connection Required",
            "description": "Whether hiking requires a boat connection; null = unknown"
          },
          "arctic_circle_position": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/ArcticCirclePosition"
              },
              {
                "type": "null"
              }
            ]
          },
          "information_checked_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Information Checked At"
          },
          "country_codes": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "minItems": 1,
            "title": "Country Codes"
          },
          "terrains": {
            "items": {
              "$ref": "#/components/schemas/TrailType"
            },
            "type": "array",
            "title": "Terrains"
          },
          "region_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Region Ids"
          },
          "hiking_months": {
            "anyOf": [
              {
                "items": {
                  "type": "integer"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hiking Months"
          },
          "water_sources_status": {
            "$ref": "#/components/schemas/InformationStatus",
            "default": "unknown"
          },
          "water_sources": {
            "items": {
              "$ref": "#/components/schemas/WaterSourceType"
            },
            "type": "array",
            "title": "Water Sources"
          },
          "overnight_options_status": {
            "$ref": "#/components/schemas/InformationStatus",
            "default": "unknown"
          },
          "overnight_options": {
            "items": {
              "$ref": "#/components/schemas/AccommodationType"
            },
            "type": "array",
            "title": "Overnight Options"
          },
          "overnight_restrictions_status": {
            "$ref": "#/components/schemas/InformationStatus",
            "default": "unknown"
          },
          "overnight_restrictions": {
            "items": {
              "$ref": "#/components/schemas/RestrictionType"
            },
            "type": "array",
            "title": "Overnight Restrictions"
          },
          "ratings": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RatingWrite"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "english",
          "country_codes"
        ],
        "title": "LocationWrite"
      },
      "MapOverlay": {
        "properties": {
          "routeColorToken": {
            "type": "string",
            "title": "Routecolortoken"
          },
          "outlineColorToken": {
            "type": "string",
            "title": "Outlinecolortoken"
          },
          "startColorToken": {
            "type": "string",
            "title": "Startcolortoken"
          },
          "routeWidth": {
            "type": "number",
            "title": "Routewidth"
          },
          "outlineWidth": {
            "type": "number",
            "title": "Outlinewidth"
          },
          "markerRadius": {
            "type": "number",
            "title": "Markerradius"
          },
          "markerStrokeWidth": {
            "type": "number",
            "title": "Markerstrokewidth"
          }
        },
        "type": "object",
        "required": [
          "routeColorToken",
          "outlineColorToken",
          "startColorToken",
          "routeWidth",
          "outlineWidth",
          "markerRadius",
          "markerStrokeWidth"
        ],
        "title": "MapOverlay"
      },
      "MapShareConnection": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "connected",
              "empty",
              "authentication_failed",
              "feed_failed"
            ],
            "title": "Status"
          },
          "tested_at": {
            "type": "string",
            "format": "date-time",
            "title": "Tested At"
          },
          "detail": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Detail"
          }
        },
        "type": "object",
        "required": [
          "status",
          "tested_at"
        ],
        "title": "MapShareConnection"
      },
      "MapShareOperations": {
        "properties": {
          "configuration": {
            "$ref": "#/components/schemas/MapShareSettings"
          },
          "configuration_revision": {
            "type": "string",
            "title": "Configuration Revision"
          },
          "mapshare_url": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Mapshare Url"
          },
          "polling_interval_seconds": {
            "type": "integer",
            "title": "Polling Interval Seconds"
          },
          "discovery": {
            "$ref": "#/components/schemas/DiscoveryState"
          },
          "ongoing_hike": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PollingHike"
              },
              {
                "type": "null"
              }
            ]
          },
          "polling_expected": {
            "type": "boolean",
            "title": "Polling Expected"
          },
          "polling_health": {
            "$ref": "#/components/schemas/PollingHealth"
          },
          "poll_error": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Poll Error"
          },
          "last_poll_attempt": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Poll Attempt"
          },
          "last_successful_poll": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Successful Poll"
          },
          "last_tracking_point": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Tracking Point"
          },
          "verification": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/MapShareConnection"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "configuration",
          "configuration_revision",
          "mapshare_url",
          "polling_interval_seconds",
          "discovery",
          "ongoing_hike",
          "polling_expected",
          "polling_health",
          "poll_error",
          "last_poll_attempt",
          "last_successful_poll",
          "last_tracking_point",
          "verification"
        ],
        "title": "MapShareOperations"
      },
      "MapShareSettings": {
        "properties": {
          "password": {
            "type": "string",
            "maxLength": 256,
            "title": "Password"
          },
          "active": {
            "type": "boolean",
            "title": "Active"
          },
          "tracking_interval_minutes": {
            "type": "integer",
            "maximum": 2_147_483_647,
            "exclusiveMinimum": 0,
            "title": "Tracking Interval Minutes",
            "default": 10
          }
        },
        "type": "object",
        "required": [
          "password",
          "active"
        ],
        "title": "MapShareSettings"
      },
      "NamedLocationLink": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name"
        ],
        "title": "NamedLocationLink"
      },
      "ObservationImport": {
        "properties": {
          "source": {
            "$ref": "#/components/schemas/ObservationRole"
          },
          "applied": {
            "type": "integer",
            "title": "Applied",
            "default": 0
          },
          "duplicates": {
            "type": "integer",
            "title": "Duplicates",
            "default": 0
          },
          "outside_cutoff": {
            "type": "integer",
            "title": "Outside Cutoff",
            "default": 0
          },
          "unusable": {
            "type": "integer",
            "title": "Unusable",
            "default": 0
          },
          "suppressed": {
            "type": "boolean",
            "title": "Suppressed",
            "default": false
          },
          "totals_updated": {
            "type": "boolean",
            "title": "Totals Updated",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "source"
        ],
        "title": "ObservationImport"
      },
      "ObservationRole": {
        "type": "string",
        "enum": [
          "recorded",
          "mapshare"
        ]
      },
      "OngoingFieldHike": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "time_zone": {
            "type": "string",
            "title": "Time Zone"
          },
          "attention": {
            "items": {
              "$ref": "#/components/schemas/FieldNight"
            },
            "type": "array",
            "title": "Attention"
          },
          "recorded_nights": {
            "type": "integer",
            "title": "Recorded Nights"
          },
          "last_night": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldNight"
              },
              {
                "type": "null"
              }
            ]
          },
          "has_active_night": {
            "type": "boolean",
            "title": "Has Active Night"
          },
          "last_departure_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Departure At"
          },
          "tracking": {
            "$ref": "#/components/schemas/FieldTracking"
          },
          "stages": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldStageSummary"
              },
              {
                "type": "null"
              }
            ]
          },
          "hiking_progress": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldHikingProgress"
              },
              {
                "type": "null"
              }
            ]
          },
          "replay": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/ReplayState"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "time_zone",
          "attention",
          "recorded_nights",
          "last_night",
          "has_active_night",
          "last_departure_at",
          "tracking",
          "stages"
        ],
        "title": "OngoingFieldHike"
      },
      "OngoingHikeRead": {
        "properties": {
          "locale": {
            "type": "string",
            "title": "Locale"
          },
          "slug": {
            "type": "string",
            "title": "Slug"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          }
        },
        "type": "object",
        "required": [
          "locale",
          "slug",
          "id"
        ],
        "title": "OngoingHikeRead"
      },
      "OvernightPoiRead": {
        "properties": {
          "latitude": {
            "type": "number",
            "title": "Latitude"
          },
          "longitude": {
            "type": "number",
            "title": "Longitude"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "distance_metres": {
            "type": "number",
            "title": "Distance Metres"
          },
          "location_status": {
            "$ref": "#/components/schemas/LocationStatus"
          }
        },
        "type": "object",
        "required": [
          "latitude",
          "longitude",
          "name",
          "accommodation_type",
          "distance_metres",
          "location_status"
        ],
        "title": "OvernightPoiRead"
      },
      "OvernightStayRead": {
        "properties": {
          "latitude": {
            "type": "number",
            "maximum": 90,
            "minimum": -90,
            "title": "Latitude"
          },
          "longitude": {
            "type": "number",
            "maximum": 180,
            "minimum": -180,
            "title": "Longitude"
          },
          "name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "arrival_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Arrival At"
          },
          "departure_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Departure At"
          },
          "id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Id"
          },
          "overnight_dates": {
            "items": {
              "type": "string",
              "format": "date"
            },
            "type": "array",
            "title": "Overnight Dates"
          },
          "night_count": {
            "type": "integer",
            "title": "Night Count"
          },
          "provisional_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Provisional Date"
          },
          "stationary_since": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stationary Since"
          },
          "manual": {
            "type": "boolean",
            "title": "Manual",
            "default": false
          },
          "location_status": {
            "$ref": "#/components/schemas/LocationStatus",
            "default": "unverified"
          }
        },
        "type": "object",
        "required": [
          "latitude",
          "longitude",
          "accommodation_type",
          "id",
          "overnight_dates",
          "night_count"
        ],
        "title": "OvernightStayRead"
      },
      "OvernightStayWrite": {
        "properties": {
          "latitude": {
            "type": "number",
            "maximum": 90,
            "minimum": -90,
            "title": "Latitude"
          },
          "longitude": {
            "type": "number",
            "maximum": 180,
            "minimum": -180,
            "title": "Longitude"
          },
          "name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "arrival_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Arrival At"
          },
          "departure_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Departure At"
          },
          "overnight_dates": {
            "items": {
              "type": "string",
              "format": "date"
            },
            "type": "array",
            "maxItems": 3660,
            "minItems": 1,
            "title": "Overnight Dates"
          }
        },
        "type": "object",
        "required": [
          "latitude",
          "longitude",
          "accommodation_type",
          "overnight_dates"
        ],
        "title": "OvernightStayWrite"
      },
      "OvernightTotal": {
        "properties": {
          "accommodation_type": {
            "$ref": "#/components/schemas/AccommodationType"
          },
          "night_count": {
            "type": "integer",
            "exclusiveMinimum": 0,
            "title": "Night Count"
          }
        },
        "type": "object",
        "required": [
          "accommodation_type",
          "night_count"
        ],
        "title": "OvernightTotal"
      },
      "PageDraftWrite": {
        "properties": {
          "page_key": {
            "$ref": "#/components/schemas/PageKey"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "en",
              "cs"
            ],
            "title": "Locale"
          },
          "published": {
            "type": "boolean",
            "title": "Published",
            "default": false,
            "enum": [
              false
            ]
          },
          "indexable": {
            "type": "boolean",
            "title": "Indexable",
            "default": false
          },
          "content": {
            "oneOf": [
              {
                "$ref": "#/components/schemas/AboutDraftPageContent"
              },
              {
                "$ref": "#/components/schemas/StandardDraftPageContent"
              }
            ],
            "title": "Content",
            "discriminator": {
              "propertyName": "type",
              "mapping": {
                "about": "#/components/schemas/AboutDraftPageContent",
                "standard": "#/components/schemas/StandardDraftPageContent"
              }
            }
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "page_key",
          "locale",
          "content"
        ],
        "title": "PageDraftWrite"
      },
      "PageKey": {
        "type": "string",
        "enum": [
          "about",
          "czech-translation-notes",
          "privacy-policy"
        ],
        "title": "PageKey"
      },
      "PageRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "page_key": {
            "$ref": "#/components/schemas/PageKey"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "en",
              "cs"
            ],
            "title": "Locale"
          },
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "indexable": {
            "type": "boolean",
            "title": "Indexable"
          },
          "content": {
            "oneOf": [
              {
                "$ref": "#/components/schemas/AboutDraftPageContent"
              },
              {
                "$ref": "#/components/schemas/StandardDraftPageContent"
              }
            ],
            "title": "Content",
            "discriminator": {
              "propertyName": "type",
              "mapping": {
                "about": "#/components/schemas/AboutDraftPageContent",
                "standard": "#/components/schemas/StandardDraftPageContent"
              }
            }
          }
        },
        "type": "object",
        "required": [
          "id",
          "page_key",
          "locale",
          "published",
          "indexable",
          "content"
        ],
        "title": "PageRead"
      },
      "PageSummary": {
        "properties": {
          "page_key": {
            "$ref": "#/components/schemas/PageKey"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "en",
              "cs"
            ],
            "title": "Locale"
          },
          "indexable": {
            "type": "boolean",
            "title": "Indexable"
          },
          "available_locales": {
            "items": {
              "type": "string",
              "enum": [
                "sv",
                "en",
                "cs"
              ]
            },
            "type": "array",
            "title": "Available Locales"
          }
        },
        "type": "object",
        "required": [
          "page_key",
          "locale",
          "indexable",
          "available_locales"
        ],
        "title": "PageSummary"
      },
      "PageWrite": {
        "properties": {
          "page_key": {
            "$ref": "#/components/schemas/PageKey"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "en",
              "cs"
            ],
            "title": "Locale"
          },
          "published": {
            "type": "boolean",
            "title": "Published",
            "default": false
          },
          "indexable": {
            "type": "boolean",
            "title": "Indexable",
            "default": false
          },
          "content": {
            "oneOf": [
              {
                "$ref": "#/components/schemas/AboutPageContent"
              },
              {
                "$ref": "#/components/schemas/StandardPageContent"
              }
            ],
            "title": "Content",
            "discriminator": {
              "propertyName": "type",
              "mapping": {
                "about": "#/components/schemas/AboutPageContent",
                "standard": "#/components/schemas/StandardPageContent"
              }
            }
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "page_key",
          "locale",
          "content"
        ],
        "title": "PageWrite"
      },
      "Page_AchievementRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/AchievementRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[AchievementRead]"
      },
      "Page_AdminListItem_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/AdminListItem"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[AdminListItem]"
      },
      "Page_AdminLocationRow_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/AdminLocationRow"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[AdminLocationRow]"
      },
      "Page_HikeDiscoveryRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/HikeDiscoveryRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[HikeDiscoveryRead]"
      },
      "Page_HikeSummaryRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/HikeSummaryRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[HikeSummaryRead]"
      },
      "Page_LocationRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/LocationRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[LocationRead]"
      },
      "Page_NamedLocationLink_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/NamedLocationLink"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[NamedLocationLink]"
      },
      "Page_PageRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/PageRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[PageRead]"
      },
      "Page_PhotoRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/PhotoRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[PhotoRead]"
      },
      "Page_RegionRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/RegionRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[RegionRead]"
      },
      "Page_ReviewSummary_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/ReviewSummary"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[ReviewSummary]"
      },
      "Page_TrackCollectionRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/TrackCollectionRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[TrackCollectionRead]"
      },
      "Page_TrailFileRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/TrailFileRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[TrailFileRead]"
      },
      "Page_TranslationCandidateRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/TranslationCandidateRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "limit": {
            "type": "integer",
            "title": "Limit"
          },
          "offset": {
            "type": "integer",
            "title": "Offset"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "Page[TranslationCandidateRead]"
      },
      "PhotoEnglish": {
        "properties": {
          "alt": {
            "type": "string",
            "maxLength": 1000,
            "title": "Alt",
            "default": ""
          },
          "caption": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 5000
              },
              {
                "type": "null"
              }
            ],
            "title": "Caption"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "title": "PhotoEnglish"
      },
      "PhotoOrder": {
        "properties": {
          "expected": {
            "anyOf": [
              {
                "items": {
                  "type": "string",
                  "format": "uuid"
                },
                "type": "array",
                "maxItems": 10_000
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected"
          },
          "ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "maxItems": 10_000,
            "minItems": 1,
            "title": "Ids"
          }
        },
        "type": "object",
        "required": [
          "ids"
        ],
        "title": "PhotoOrder"
      },
      "PhotoRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "hike_id": {
            "type": "string",
            "format": "uuid",
            "title": "Hike Id"
          },
          "sort_order": {
            "type": "integer",
            "title": "Sort Order"
          },
          "width": {
            "type": "integer",
            "title": "Width"
          },
          "height": {
            "type": "integer",
            "title": "Height"
          },
          "thumbnail_url": {
            "type": "string",
            "title": "Thumbnail Url"
          },
          "image_url": {
            "type": "string",
            "title": "Image Url"
          },
          "alt": {
            "type": "string",
            "title": "Alt"
          },
          "caption": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Caption"
          },
          "translation": {
            "additionalProperties": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "boolean"
                }
              ]
            },
            "type": "object",
            "title": "Translation"
          }
        },
        "type": "object",
        "required": [
          "id",
          "hike_id",
          "sort_order",
          "width",
          "height",
          "thumbnail_url",
          "image_url",
          "alt",
          "caption",
          "translation"
        ],
        "title": "PhotoRead"
      },
      "PhotoWrite": {
        "properties": {
          "english": {
            "$ref": "#/components/schemas/PhotoEnglish"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "english"
        ],
        "title": "PhotoWrite"
      },
      "PlannedFieldHike": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "time_zone": {
            "type": "string",
            "title": "Time Zone"
          },
          "planned_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Planned Start At"
          },
          "replay_test": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldTest"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "time_zone",
          "planned_start_at"
        ],
        "title": "PlannedFieldHike"
      },
      "PlannedMap": {
        "properties": {
          "tracking_only": {
            "type": "boolean",
            "title": "Tracking Only",
            "default": false
          },
          "connections": {
            "items": {
              "items": {
                "items": {
                  "type": "number"
                },
                "type": "array"
              },
              "type": "array"
            },
            "type": "array",
            "title": "Connections"
          },
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "hike_status": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeStatus"
              },
              {
                "type": "null"
              }
            ]
          },
          "lines": {
            "items": {
              "items": {
                "items": {
                  "type": "number"
                },
                "type": "array"
              },
              "type": "array"
            },
            "type": "array",
            "title": "Lines"
          },
          "bounds": {
            "items": {
              "items": {
                "type": "number"
              },
              "type": "array"
            },
            "type": "array",
            "title": "Bounds"
          },
          "start": {
            "items": {
              "type": "number"
            },
            "type": "array",
            "title": "Start"
          },
          "finish": {
            "items": {
              "type": "number"
            },
            "type": "array",
            "title": "Finish"
          },
          "labels": {
            "additionalProperties": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ]
            },
            "type": "object",
            "title": "Labels"
          },
          "circular": {
            "type": "boolean",
            "title": "Circular"
          },
          "total": {
            "type": "number",
            "title": "Total"
          },
          "stop": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RoutePoint"
              },
              {
                "type": "null"
              }
            ]
          },
          "style": {
            "additionalProperties": true,
            "type": "object",
            "title": "Style"
          },
          "overlay": {
            "$ref": "#/components/schemas/MapOverlay"
          },
          "tokens": {
            "additionalProperties": {
              "type": "string"
            },
            "type": "object",
            "title": "Tokens"
          },
          "stages": {
            "items": {
              "$ref": "#/components/schemas/StageRead"
            },
            "type": "array",
            "title": "Stages"
          }
        },
        "type": "object",
        "required": [
          "revision",
          "lines",
          "bounds",
          "start",
          "finish",
          "labels",
          "circular",
          "total",
          "style",
          "overlay",
          "tokens"
        ],
        "title": "PlannedMap"
      },
      "PollingHealth": {
        "type": "string",
        "enum": [
          "idle",
          "waiting",
          "healthy",
          "failed",
          "stale",
          "unavailable"
        ]
      },
      "PollingHike": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name"
        ],
        "title": "PollingHike"
      },
      "Position": {
        "properties": {
          "coordinates": {
            "items": {
              "type": "number"
            },
            "type": "array",
            "title": "Coordinates"
          },
          "line": {
            "type": "integer",
            "title": "Line"
          },
          "edge": {
            "type": "integer",
            "title": "Edge"
          },
          "distance": {
            "type": "number",
            "title": "Distance"
          },
          "offset": {
            "type": "number",
            "title": "Offset"
          },
          "recorded_at": {
            "type": "string",
            "format": "date-time",
            "title": "Recorded At"
          }
        },
        "type": "object",
        "required": [
          "coordinates",
          "line",
          "edge",
          "distance",
          "offset",
          "recorded_at"
        ],
        "title": "Position"
      },
      "Progress": {
        "properties": {
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "status": {
            "type": "string",
            "enum": [
              "notStarted",
              "active",
              "awaiting",
              "stopped",
              "unavailable",
              "conflict"
            ],
            "title": "Status"
          },
          "operational_replay": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/ReplayState"
              },
              {
                "type": "null"
              }
            ]
          },
          "position": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Position"
              },
              {
                "type": "null"
              }
            ]
          },
          "first_recorded_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "First Recorded At"
          },
          "latest_recorded_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Latest Recorded At"
          },
          "tracking_interval_minutes": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking Interval Minutes"
          },
          "latest_retrieved_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Latest Retrieved At"
          },
          "average_metres_per_day": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Average Metres Per Day"
          },
          "walking_metres_per_hour": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Walking Metres Per Hour"
          },
          "current_walking_metres_per_hour": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Current Walking Metres Per Hour"
          },
          "completed": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completed"
          },
          "remaining": {
            "type": "number",
            "title": "Remaining"
          },
          "percentage": {
            "type": "number",
            "title": "Percentage"
          },
          "backtracked": {
            "type": "number",
            "title": "Backtracked"
          },
          "stage_statuses": {
            "additionalProperties": {
              "$ref": "#/components/schemas/StageStatus"
            },
            "type": "object",
            "title": "Stage Statuses"
          }
        },
        "type": "object",
        "required": [
          "revision",
          "status",
          "completed",
          "remaining",
          "percentage",
          "backtracked"
        ],
        "title": "Progress"
      },
      "ProgressCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "progress"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "ProgressCard"
      },
      "PublicPage": {
        "properties": {
          "page_key": {
            "$ref": "#/components/schemas/PageKey"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "en",
              "cs"
            ],
            "title": "Locale"
          },
          "indexable": {
            "type": "boolean",
            "title": "Indexable"
          },
          "available_locales": {
            "items": {
              "type": "string",
              "enum": [
                "sv",
                "en",
                "cs"
              ]
            },
            "type": "array",
            "title": "Available Locales"
          },
          "content": {
            "oneOf": [
              {
                "$ref": "#/components/schemas/AboutPageContent"
              },
              {
                "$ref": "#/components/schemas/StandardPageContent"
              }
            ],
            "title": "Content",
            "discriminator": {
              "propertyName": "type",
              "mapping": {
                "about": "#/components/schemas/AboutPageContent",
                "standard": "#/components/schemas/StandardPageContent"
              }
            }
          }
        },
        "type": "object",
        "required": [
          "page_key",
          "locale",
          "indexable",
          "available_locales",
          "content"
        ],
        "title": "PublicPage"
      },
      "RatingWrite": {
        "properties": {
          "facilities": {
            "anyOf": [
              {
                "type": "integer",
                "maximum": 10,
                "minimum": -1
              },
              {
                "type": "null"
              }
            ],
            "title": "Facilities",
            "description": "-1 = N/A; 0–10 = 0–5 stars; null = unrated"
          },
          "maintenance": {
            "anyOf": [
              {
                "type": "integer",
                "maximum": 10,
                "minimum": -1
              },
              {
                "type": "null"
              }
            ],
            "title": "Maintenance",
            "description": "-1 = N/A; 0–10 = 0–5 stars; null = unrated"
          },
          "resupplies": {
            "anyOf": [
              {
                "type": "integer",
                "maximum": 10,
                "minimum": -1
              },
              {
                "type": "null"
              }
            ],
            "title": "Resupplies",
            "description": "-1 = N/A; 0–10 = 0–5 stars; null = unrated"
          },
          "public_transport": {
            "anyOf": [
              {
                "type": "integer",
                "maximum": 10,
                "minimum": -1
              },
              {
                "type": "null"
              }
            ],
            "title": "Public Transport",
            "description": "-1 = N/A; 0–10 = 0–5 stars; null = unrated"
          },
          "difficulty": {
            "anyOf": [
              {
                "type": "integer",
                "maximum": 10,
                "minimum": -1
              },
              {
                "type": "null"
              }
            ],
            "title": "Difficulty",
            "description": "-1 = N/A; 0–10 = 0–5 stars; null = unrated"
          },
          "assessed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Assessed At"
          }
        },
        "type": "object",
        "title": "RatingWrite"
      },
      "RegionEnglish": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "RegionEnglish"
      },
      "RegionRead": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "translation": {
            "$ref": "#/components/schemas/TranslationMetadata"
          }
        },
        "type": "object",
        "required": [
          "name",
          "id",
          "translation"
        ],
        "title": "RegionRead"
      },
      "RegionWrite": {
        "properties": {
          "english": {
            "$ref": "#/components/schemas/RegionEnglish"
          }
        },
        "type": "object",
        "required": [
          "english"
        ],
        "title": "RegionWrite"
      },
      "Replay": {
        "properties": {
          "route": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PlannedMap"
              },
              {
                "type": "null"
              }
            ]
          },
          "progress": {
            "$ref": "#/components/schemas/Progress"
          },
          "overnight_stays": {
            "items": {
              "$ref": "#/components/schemas/OvernightStayRead"
            },
            "type": "array",
            "title": "Overnight Stays"
          },
          "start": {
            "type": "string",
            "format": "date-time",
            "title": "Start"
          },
          "end": {
            "type": "string",
            "format": "date-time",
            "title": "End"
          }
        },
        "type": "object",
        "required": [
          "progress",
          "overnight_stays",
          "start",
          "end"
        ],
        "title": "Replay"
      },
      "ReplayControl": {
        "properties": {
          "action": {
            "type": "string",
            "enum": [
              "pause",
              "resume",
              "slower",
              "faster"
            ],
            "title": "Action"
          }
        },
        "type": "object",
        "required": [
          "action"
        ],
        "title": "ReplayControl"
      },
      "ReplaySource": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "type": "string",
            "title": "Title"
          }
        },
        "type": "object",
        "required": [
          "id",
          "title"
        ],
        "title": "ReplaySource"
      },
      "ReplayState": {
        "properties": {
          "time": {
            "type": "string",
            "format": "date-time",
            "title": "Time"
          },
          "speed": {
            "type": "integer",
            "title": "Speed"
          },
          "status": {
            "type": "string",
            "enum": [
              "running",
              "paused",
              "exhausted"
            ],
            "title": "Status"
          }
        },
        "type": "object",
        "required": [
          "time",
          "speed",
          "status"
        ],
        "title": "ReplayState"
      },
      "RequeueRead": {
        "properties": {
          "queued": {
            "type": "integer",
            "title": "Queued"
          },
          "skipped": {
            "type": "integer",
            "title": "Skipped"
          }
        },
        "type": "object",
        "required": [
          "queued",
          "skipped"
        ],
        "title": "RequeueRead"
      },
      "RequeueWrite": {
        "properties": {
          "include_outdated": {
            "type": "boolean",
            "title": "Include Outdated",
            "default": false
          },
          "entity_type": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "hike",
                  "location",
                  "region",
                  "achievement",
                  "photo",
                  "hike_geographic_label"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Entity Type"
          },
          "entity_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Entity Id"
          },
          "locale": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "sv",
                  "cs"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Locale"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "title": "RequeueWrite"
      },
      "RestrictionType": {
        "type": "string",
        "enum": [
          "camping_restricted",
          "advance_booking_required",
          "fees_apply"
        ],
        "title": "RestrictionType"
      },
      "ReviewSummary": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name"
        ],
        "title": "ReviewSummary"
      },
      "ReviewWrite-Output": {
        "properties": {
          "review_status": {
            "$ref": "#/components/schemas/TranslationReviewStatus"
          },
          "expected": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TranslationReviewStatus"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "review_status"
        ],
        "title": "ReviewWrite"
      },
      "RouteCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "route"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "RouteCard"
      },
      "RoutePoint": {
        "properties": {
          "coordinates": {
            "items": {
              "type": "number"
            },
            "type": "array",
            "title": "Coordinates"
          },
          "line": {
            "type": "integer",
            "title": "Line"
          },
          "edge": {
            "type": "integer",
            "title": "Edge"
          }
        },
        "type": "object",
        "required": [
          "coordinates",
          "line",
          "edge"
        ],
        "title": "RoutePoint"
      },
      "RouteScope": {
        "type": "string",
        "enum": [
          "full_trail",
          "trail_section",
          "named_hiking_route",
          "custom_route"
        ],
        "title": "RouteScope"
      },
      "SearchHit": {
        "properties": {
          "entity": {
            "type": "string",
            "enum": [
              "hike",
              "trail",
              "hikingArea",
              "region",
              "trackCollection",
              "page",
              "photo",
              "achievement"
            ],
            "title": "Entity"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Title"
          },
          "hike_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Id"
          },
          "locale": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Locale"
          },
          "name_match": {
            "type": "boolean",
            "title": "Name Match"
          },
          "related": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/SearchLink"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "entity",
          "id",
          "title",
          "hike_id",
          "locale",
          "name_match",
          "related"
        ],
        "title": "SearchHit"
      },
      "SearchLink": {
        "properties": {
          "entity": {
            "type": "string",
            "enum": [
              "hike",
              "trail",
              "hikingArea",
              "region",
              "trackCollection",
              "page",
              "photo",
              "achievement"
            ],
            "title": "Entity"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Title"
          },
          "hike_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Id"
          }
        },
        "type": "object",
        "required": [
          "entity",
          "id",
          "title",
          "hike_id"
        ],
        "title": "SearchLink"
      },
      "SectionPatch": {
        "properties": {
          "changes": {
            "items": {
              "$ref": "#/components/schemas/FieldChange"
            },
            "type": "array",
            "maxItems": 512,
            "minItems": 1,
            "title": "Changes"
          },
          "context": {
            "additionalProperties": {
              "$ref": "#/components/schemas/JsonValue"
            },
            "type": "object",
            "title": "Context"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "SectionPatch"
      },
      "SnapToPoi": {
        "properties": {
          "latitude": {
            "type": "number",
            "maximum": 90,
            "minimum": -90,
            "title": "Latitude"
          },
          "longitude": {
            "type": "number",
            "maximum": 180,
            "minimum": -180,
            "title": "Longitude"
          }
        },
        "type": "object",
        "required": [
          "latitude",
          "longitude"
        ],
        "title": "SnapToPoi"
      },
      "SocialFeedCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "social_feed"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "SocialFeedCard"
      },
      "SourcePreview": {
        "properties": {
          "source": {
            "type": "string",
            "enum": [
              "planning",
              "recorded",
              "mapshare"
            ],
            "title": "Source"
          },
          "title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Title"
          },
          "filenames": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Filenames"
          },
          "timestamp_order_conflict": {
            "type": "boolean",
            "title": "Timestamp Order Conflict",
            "default": false
          },
          "location_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Location Ids"
          },
          "time_zones": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Time Zones"
          },
          "point_count": {
            "type": "integer",
            "title": "Point Count"
          },
          "distance_km": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Distance Km"
          },
          "ascent_m": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent M"
          },
          "start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start At"
          },
          "end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "End At"
          }
        },
        "type": "object",
        "required": [
          "source",
          "point_count"
        ],
        "title": "SourcePreview"
      },
      "StageOverride": {
        "properties": {
          "status": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "pending",
                  "completed",
                  "skipped"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Status"
          },
          "completion_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion Date"
          },
          "completion_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion At"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "title": "StageOverride"
      },
      "StageRead": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "pending",
              "completed",
              "skipped"
            ],
            "title": "Status"
          },
          "completion_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion Date"
          },
          "completion_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion At"
          },
          "track_id": {
            "type": "string",
            "format": "uuid",
            "title": "Track Id"
          },
          "number": {
            "type": "string",
            "title": "Number"
          },
          "name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "start": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start"
          },
          "end": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          },
          "distance_metres": {
            "type": "number",
            "title": "Distance Metres"
          },
          "ascent_metres": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Ascent Metres"
          },
          "descent_metres": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Descent Metres"
          },
          "first_line": {
            "type": "integer",
            "title": "First Line"
          },
          "last_line": {
            "type": "integer",
            "title": "Last Line"
          }
        },
        "type": "object",
        "required": [
          "status",
          "track_id",
          "number",
          "start",
          "end",
          "distance_metres",
          "ascent_metres",
          "descent_metres",
          "first_line",
          "last_line"
        ],
        "title": "StageRead"
      },
      "StageRename": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Name"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "id",
          "name"
        ],
        "title": "StageRename"
      },
      "StageReview": {
        "properties": {
          "source_id": {
            "type": "string",
            "title": "Source Id"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "stage": {
            "type": "string",
            "title": "Stage"
          },
          "start": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start"
          },
          "end": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          },
          "reviewed": {
            "type": "boolean",
            "title": "Reviewed",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "source_id",
          "position",
          "name",
          "stage"
        ],
        "title": "StageReview"
      },
      "StageStatus": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "pending",
              "completed",
              "skipped"
            ],
            "title": "Status"
          },
          "completion_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion Date"
          },
          "completion_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Completion At"
          }
        },
        "type": "object",
        "required": [
          "status"
        ],
        "title": "StageStatus"
      },
      "StandardDraftPageContent": {
        "properties": {
          "eyebrow": {
            "type": "string",
            "maxLength": 200,
            "title": "Eyebrow",
            "default": ""
          },
          "title": {
            "type": "string",
            "maxLength": 300,
            "title": "Title",
            "default": ""
          },
          "introduction": {
            "type": "string",
            "maxLength": 3000,
            "title": "Introduction",
            "default": ""
          },
          "body_markdown": {
            "type": "string",
            "maxLength": 100_000,
            "title": "Body Markdown",
            "default": ""
          },
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "standard"
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type"
        ],
        "title": "StandardDraftPageContent"
      },
      "StandardPageContent": {
        "properties": {
          "eyebrow": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Eyebrow"
          },
          "title": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Title"
          },
          "introduction": {
            "type": "string",
            "maxLength": 3000,
            "minLength": 1,
            "title": "Introduction"
          },
          "body_markdown": {
            "type": "string",
            "maxLength": 100_000,
            "minLength": 1,
            "title": "Body Markdown"
          },
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "standard"
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "eyebrow",
          "title",
          "introduction",
          "body_markdown",
          "type"
        ],
        "title": "StandardPageContent"
      },
      "StartFieldHike": {
        "properties": {
          "configuration_revision": {
            "type": "string",
            "title": "Configuration Revision"
          }
        },
        "type": "object",
        "required": [
          "configuration_revision"
        ],
        "title": "StartFieldHike"
      },
      "TrackCollectionDetail": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "source_id": {
            "type": "string",
            "title": "Source Id"
          },
          "direction": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Direction"
          },
          "location_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Id"
          },
          "hike_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Id"
          },
          "unattached": {
            "type": "boolean",
            "title": "Unattached"
          },
          "can_delete": {
            "type": "boolean",
            "title": "Can Delete"
          },
          "relations": {
            "items": {
              "$ref": "#/components/schemas/ListingRelation"
            },
            "type": "array",
            "title": "Relations"
          },
          "staged": {
            "type": "boolean",
            "title": "Staged"
          },
          "stages": {
            "items": {
              "$ref": "#/components/schemas/CollectionStage"
            },
            "type": "array",
            "title": "Stages"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "source_id",
          "direction",
          "location_id",
          "hike_id",
          "unattached",
          "can_delete",
          "relations",
          "staged",
          "stages"
        ],
        "title": "TrackCollectionDetail"
      },
      "TrackCollectionRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "source_id": {
            "type": "string",
            "title": "Source Id"
          },
          "direction": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Direction"
          },
          "location_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Id"
          },
          "hike_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Id"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "source_id",
          "direction",
          "location_id",
          "hike_id"
        ],
        "title": "TrackCollectionRead"
      },
      "TrackCollectionWrite": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Name"
          },
          "stages": {
            "items": {
              "$ref": "#/components/schemas/StageRename"
            },
            "type": "array",
            "title": "Stages"
          },
          "attach_trail_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Attach Trail Id"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "name"
        ],
        "title": "TrackCollectionWrite"
      },
      "TrailFileRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "name": {
            "type": "string",
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name"
        ],
        "title": "TrailFileRead"
      },
      "TrailTimeZonePreview": {
        "properties": {
          "time_zones": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Time Zones"
          }
        },
        "type": "object",
        "required": [
          "time_zones"
        ],
        "title": "TrailTimeZonePreview"
      },
      "TrailTimeZoneRequest": {
        "properties": {
          "collection_id": {
            "type": "string",
            "format": "uuid",
            "title": "Collection Id"
          },
          "route_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Route Ids"
          }
        },
        "type": "object",
        "required": [
          "collection_id"
        ],
        "title": "TrailTimeZoneRequest"
      },
      "TrailType": {
        "type": "string",
        "enum": [
          "mountains",
          "lowlands",
          "coastal"
        ],
        "title": "TrailType"
      },
      "TranslationCandidateRead": {
        "properties": {
          "entity_type": {
            "type": "string",
            "enum": [
              "hike",
              "location",
              "region",
              "achievement",
              "photo",
              "hike_geographic_label"
            ],
            "title": "Entity Type"
          },
          "entity_id": {
            "type": "string",
            "format": "uuid",
            "title": "Entity Id"
          },
          "title": {
            "type": "string",
            "title": "Title"
          },
          "locale": {
            "type": "string",
            "enum": [
              "sv",
              "cs"
            ],
            "title": "Locale"
          },
          "review_status": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Review Status"
          },
          "is_missing": {
            "type": "boolean",
            "title": "Is Missing"
          },
          "is_outdated": {
            "type": "boolean",
            "title": "Is Outdated"
          },
          "already_queued": {
            "type": "boolean",
            "title": "Already Queued"
          }
        },
        "type": "object",
        "required": [
          "entity_type",
          "entity_id",
          "title",
          "locale",
          "review_status",
          "is_missing",
          "is_outdated",
          "already_queued"
        ],
        "title": "TranslationCandidateRead"
      },
      "TranslationMetadata": {
        "properties": {
          "locale": {
            "type": "string",
            "title": "Locale"
          },
          "review_status": {
            "$ref": "#/components/schemas/TranslationReviewStatus"
          },
          "is_outdated": {
            "type": "boolean",
            "title": "Is Outdated"
          }
        },
        "type": "object",
        "required": [
          "locale",
          "review_status",
          "is_outdated"
        ],
        "title": "TranslationMetadata"
      },
      "TranslationReviewStatus": {
        "type": "string",
        "enum": [
          "manual",
          "source",
          "unreviewed",
          "approved",
          "needs_retranslation"
        ],
        "title": "TranslationReviewStatus"
      },
      "TranslationReviewWrite": {
        "properties": {
          "expected": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected"
          },
          "review_status": {
            "type": "string",
            "enum": [
              "unreviewed",
              "approved",
              "needs_retranslation",
              "manual"
            ],
            "title": "Review Status"
          }
        },
        "type": "object",
        "required": [
          "review_status"
        ],
        "title": "TranslationReviewWrite"
      },
      "ValidationError": {
        "properties": {
          "loc": {
            "items": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "integer"
                }
              ]
            },
            "type": "array",
            "title": "Location"
          },
          "msg": {
            "type": "string",
            "title": "Message"
          },
          "type": {
            "type": "string",
            "title": "Error Type"
          },
          "input": {
            "title": "Input"
          },
          "ctx": {
            "type": "object",
            "title": "Context"
          }
        },
        "type": "object",
        "required": [
          "loc",
          "msg",
          "type"
        ],
        "title": "ValidationError"
      },
      "WaterSourceType": {
        "type": "string",
        "enum": [
          "tap",
          "shop",
          "natural"
        ],
        "title": "WaterSourceType"
      },
      "Waymarking": {
        "type": "string",
        "enum": [
          "waymarked",
          "partly_waymarked",
          "unmarked"
        ],
        "title": "Waymarking"
      },
      "YouTubeVideoCard": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "enum": [
              "youtube_video"
            ]
          },
          "url": {
            "type": "string",
            "maxLength": 2083,
            "minLength": 1,
            "format": "uri",
            "title": "Url"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "type",
          "url"
        ],
        "title": "YouTubeVideoCard"
      },
      "knut_vandrar_backend__api__authored__ReviewWrite": {
        "properties": {
          "review_status": {
            "$ref": "#/components/schemas/TranslationReviewStatus"
          },
          "expected": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TranslationReviewStatus"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "review_status"
        ],
        "title": "ReviewWrite"
      },
      "knut_vandrar_backend__api__tracks__ReviewWrite": {
        "properties": {
          "name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Name"
          },
          "direction": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "forward",
                  "backward"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Direction"
          },
          "stage": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/StageReview"
              },
              {
                "type": "null"
              }
            ]
          },
          "accept_all": {
            "type": "boolean",
            "title": "Accept All",
            "default": false
          },
          "expected": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/CollectionReview"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "title": "ReviewWrite"
      }
    },
    "securitySchemes": {
      "AdminBearer": {
        "type": "http",
        "scheme": "bearer"
      }
    }
  }
} as const
