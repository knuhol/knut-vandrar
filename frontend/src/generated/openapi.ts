/* Generated from FastAPI by backend/scripts/export_openapi.py. */
export const openapi = {
  "openapi": "3.1.0",
  "info": {
    "title": "knut-vandrar API",
    "version": "0.1.0"
  },
  "paths": {
    "/api/admin/api-access/credentials": {
      "get": {
        "tags": [
          "API access"
        ],
        "summary": "List Credentials",
        "operationId": "list_credentials_api_admin_api_access_credentials_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "X-API-Access-Proof",
            "in": "header",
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
              "title": "X-Api-Access-Proof"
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
                    "$ref": "#/components/schemas/CredentialRead"
                  },
                  "title": "Response List Credentials Api Admin Api Access Credentials Get"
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
          "API access"
        ],
        "summary": "Create Credential",
        "operationId": "create_credential_api_admin_api_access_credentials_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "X-API-Access-Proof",
            "in": "header",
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
              "title": "X-Api-Access-Proof"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CredentialCreate"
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
                  "$ref": "#/components/schemas/IssuedCredential"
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
    "/api/admin/api-access/credentials/{credential_id}/revoke": {
      "post": {
        "tags": [
          "API access"
        ],
        "summary": "Revoke",
        "operationId": "revoke_api_admin_api_access_credentials__credential_id__revoke_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "credential_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Credential Id"
            }
          },
          {
            "name": "X-API-Access-Proof",
            "in": "header",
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
              "title": "X-Api-Access-Proof"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CredentialRead"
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
    "/api/admin/api-access/events": {
      "get": {
        "tags": [
          "API access"
        ],
        "summary": "List Events",
        "operationId": "list_events_api_admin_api_access_events_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "credential_id",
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
              "title": "Credential Id"
            }
          },
          {
            "name": "outcome",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "successful",
                    "failed",
                    "denied"
                  ],
                  "type": "string"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Outcome"
            }
          },
          {
            "name": "start",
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
              "title": "Start"
            }
          },
          {
            "name": "end",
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
              "title": "End"
            }
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 1_000_000,
              "minimum": 1,
              "default": 1,
              "title": "Page"
            }
          },
          {
            "name": "page_size",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 50,
              "minimum": 1,
              "default": 10,
              "title": "Page Size"
            }
          },
          {
            "name": "X-API-Access-Proof",
            "in": "header",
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
              "title": "X-Api-Access-Proof"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/EventPage"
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
        "security": [
          {
            "AdminBearer": []
          }
        ],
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
    "/api/admin/tags": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Registry",
        "operationId": "registry_api_admin_tags_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TagRegistryRead"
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
      "post": {
        "tags": [
          "tags"
        ],
        "summary": "Create Tag",
        "operationId": "create_tag_api_admin_tags_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagWrite"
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
                  "$ref": "#/components/schemas/TagDefinition"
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
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/tags/group-options": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Group Options",
        "operationId": "group_options_api_admin_tags_group_options_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "items": {
                    "$ref": "#/components/schemas/TagGroupSummary"
                  },
                  "type": "array",
                  "title": "Response Group Options Api Admin Tags Group Options Get"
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
    "/api/admin/tags/lookup": {
      "post": {
        "tags": [
          "tags"
        ],
        "summary": "Lookup Tags",
        "operationId": "lookup_tags_api_admin_tags_lookup_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagLookup"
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
                  "items": {
                    "$ref": "#/components/schemas/TagSummary"
                  },
                  "type": "array",
                  "title": "Response Lookup Tags Api Admin Tags Lookup Post"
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
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/tags/options": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Search Options",
        "operationId": "search_options_api_admin_tags_options_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "query",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "maxLength": 200,
              "default": "",
              "title": "Query"
            }
          },
          {
            "name": "entity",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "$ref": "#/components/schemas/TagEntity"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity"
            }
          },
          {
            "name": "membership",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Membership"
            }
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
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TagOption_"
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
    "/api/admin/tags/listing": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Registry Listing",
        "operationId": "registry_listing_api_admin_tags_listing_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "query",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "maxLength": 200,
              "default": "",
              "title": "Query"
            }
          },
          {
            "name": "entity",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "$ref": "#/components/schemas/TagEntity"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity"
            }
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
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "maximum": 100,
              "minimum": 1,
              "description": "Maximum entries to return",
              "default": 50,
              "title": "Limit"
            },
            "description": "Maximum entries to return"
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_RegistryListingRow_"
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
    "/api/admin/tags/order": {
      "put": {
        "tags": [
          "tags"
        ],
        "summary": "Save Order",
        "operationId": "save_order_api_admin_tags_order_put",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagOrder"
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
                  "$ref": "#/components/schemas/TagRegistryRead"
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
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/tags/membership-options": {
      "post": {
        "tags": [
          "tags"
        ],
        "summary": "Group Membership Options",
        "operationId": "group_membership_options_api_admin_tags_membership_options_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/MembershipPreview"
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
                  "items": {
                    "$ref": "#/components/schemas/MembershipAvailability"
                  },
                  "type": "array",
                  "title": "Response Group Membership Options Api Admin Tags Membership Options Post"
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
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/tags/groups/{group_id}": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Get Group",
        "operationId": "get_group_api_admin_tags_groups__group_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TagGroupDefinition"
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
          "tags"
        ],
        "summary": "Update Group",
        "operationId": "update_group_api_admin_tags_groups__group_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagGroupEdit"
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
                  "$ref": "#/components/schemas/TagGroupDefinition"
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
      "delete": {
        "tags": [
          "tags"
        ],
        "summary": "Delete Group",
        "operationId": "delete_group_api_admin_tags_groups__group_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagDeletionConfirmation"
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
        },
        "x-admin-only": true
      }
    },
    "/api/admin/tags/groups": {
      "post": {
        "tags": [
          "tags"
        ],
        "summary": "Create Group",
        "operationId": "create_group_api_admin_tags_groups_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagGroupEdit"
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
                  "$ref": "#/components/schemas/TagGroupDefinition"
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
        ],
        "x-admin-only": true
      }
    },
    "/api/admin/tags/groups/{group_id}/deletion": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Group Deletion Preview",
        "operationId": "group_deletion_preview_api_admin_tags_groups__group_id__deletion_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TagDeletionPreview"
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
    "/api/admin/tags/{tag_id}": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Get Tag",
        "operationId": "get_tag_api_admin_tags__tag_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TagDefinition"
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
          "tags"
        ],
        "summary": "Patch Tag",
        "operationId": "patch_tag_api_admin_tags__tag_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TranslatedSectionPatch"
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
                  "$ref": "#/components/schemas/TagDefinition"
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
      "delete": {
        "tags": [
          "tags"
        ],
        "summary": "Delete Tag",
        "operationId": "delete_tag_api_admin_tags__tag_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TagDeletionConfirmation"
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
        },
        "x-admin-only": true
      }
    },
    "/api/admin/tags/{tag_id}/deletion": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Tag Deletion Preview",
        "operationId": "tag_deletion_preview_api_admin_tags__tag_id__deletion_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TagDeletionPreview"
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
    "/api/admin/tags/{tag_id}/usage-summary": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Tag Usage Summary",
        "operationId": "tag_usage_summary_api_admin_tags__tag_id__usage_summary_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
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
                    "$ref": "#/components/schemas/TagUsageSummary"
                  },
                  "title": "Response Tag Usage Summary Api Admin Tags  Tag Id  Usage Summary Get"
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
    "/api/admin/tags/groups/{group_id}/usage-summary": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Group Usage Summary",
        "operationId": "group_usage_summary_api_admin_tags_groups__group_id__usage_summary_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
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
                    "$ref": "#/components/schemas/TagUsageSummary"
                  },
                  "title": "Response Group Usage Summary Api Admin Tags Groups  Group Id  Usage Summary Get"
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
    "/api/admin/tags/groups/{group_id}/usage": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Group Usage",
        "operationId": "group_usage_api_admin_tags_groups__group_id__usage_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "group_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Group Id"
            }
          },
          {
            "name": "entity",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "$ref": "#/components/schemas/TagEntity"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity"
            }
          },
          {
            "name": "query",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "",
              "title": "Query"
            }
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
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TagUsage_"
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
    "/api/admin/tags/{tag_id}/usage": {
      "get": {
        "tags": [
          "tags"
        ],
        "summary": "Tag Usage",
        "operationId": "tag_usage_api_admin_tags__tag_id__usage_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "tag_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Tag Id"
            }
          },
          {
            "name": "entity",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "$ref": "#/components/schemas/TagEntity"
                },
                {
                  "type": "null"
                }
              ],
              "title": "Entity"
            }
          },
          {
            "name": "query",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "",
              "title": "Query"
            }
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
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Page_TagUsage_"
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
          },
          {
            "name": "query",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "default": "",
              "title": "Query"
            }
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
                  "$ref": "#/components/schemas/PhotoGalleryPage"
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
    "/api/hikes/{hike_id}/photos/translations-missing": {
      "get": {
        "tags": [
          "photos"
        ],
        "summary": "Photo Translations Missing",
        "operationId": "photo_translations_missing_api_hikes__hike_id__photos_translations_missing_get",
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
                  "type": "boolean",
                  "title": "Response Photo Translations Missing Api Hikes  Hike Id  Photos Translations Missing Get"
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
                "$ref": "#/components/schemas/TranslatedSectionPatch"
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
          },
          {
            "name": "was_cover",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Was Cover"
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
    "/api/hikes/{hike_id}/photos/featured": {
      "put": {
        "tags": [
          "photos"
        ],
        "summary": "Set Featured",
        "operationId": "set_featured_api_hikes__hike_id__photos_featured_put",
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
                "$ref": "#/components/schemas/PhotoFeaturedWrite"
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
                  "$ref": "#/components/schemas/PhotoFeaturedRead"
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
    "/api/hikes/{hike_id}/photos/cover": {
      "put": {
        "tags": [
          "photos"
        ],
        "summary": "Set Cover",
        "operationId": "set_cover_api_hikes__hike_id__photos_cover_put",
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
                "$ref": "#/components/schemas/PhotoCoverWrite"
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
                  "$ref": "#/components/schemas/PhotoCoverRead"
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
                  "$ref": "#/components/schemas/PlannedMap"
                }
              }
            }
          },
          "204": {
            "description": "The hike has no live tracking geometry yet"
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
    "/api/hikes/{hike_id}/stages/automation/preview": {
      "post": {
        "tags": [
          "tracking"
        ],
        "summary": "Preview Itinerary Automation",
        "operationId": "preview_itinerary_automation_api_hikes__hike_id__stages_automation_preview_post",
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
                "$ref": "#/components/schemas/StageBulkWandChange"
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
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/AdminStageRead"
                  },
                  "title": "Response Preview Itinerary Automation Api Hikes  Hike Id  Stages Automation Preview Post"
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
    "/api/hikes/{hike_id}/stages/automation": {
      "put": {
        "tags": [
          "tracking"
        ],
        "summary": "Set Itinerary Automation",
        "operationId": "set_itinerary_automation_api_hikes__hike_id__stages_automation_put",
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
                "$ref": "#/components/schemas/StageBulkWandChange"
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
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/AdminStageRead"
                  },
                  "title": "Response Set Itinerary Automation Api Hikes  Hike Id  Stages Automation Put"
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
    "/api/hikes/{hike_id}/stages/{track_id}/preview": {
      "post": {
        "tags": [
          "tracking"
        ],
        "summary": "Preview Stage Override",
        "operationId": "preview_stage_override_api_hikes__hike_id__stages__track_id__preview_post",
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
    "/api/hikes/{hike_id}/overnight-stays/automation": {
      "put": {
        "tags": [
          "overnights"
        ],
        "summary": "Set Overnight Automation",
        "operationId": "set_overnight_automation_api_hikes__hike_id__overnight_stays_automation_put",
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
                "$ref": "#/components/schemas/BulkWandChange"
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
                  "$ref": "#/components/schemas/OvernightAutomationRead"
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
      "patch": {
        "tags": [
          "overnights"
        ],
        "summary": "Save Automation Edit",
        "operationId": "save_automation_edit_api_hikes__hike_id__overnight_stays_automation_patch",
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
                "$ref": "#/components/schemas/OvernightAutomationEdit"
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
                  "$ref": "#/components/schemas/OvernightAutomationRead"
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
    "/api/hikes/{hike_id}/overnight-stays/automation/preview": {
      "post": {
        "tags": [
          "overnights"
        ],
        "summary": "Preview Automation Edit",
        "operationId": "preview_automation_edit_api_hikes__hike_id__overnight_stays_automation_preview_post",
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
                "$ref": "#/components/schemas/OvernightAutomationEdit"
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
                  "$ref": "#/components/schemas/OvernightAutomationRead"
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
    "/api/hikes/{hike_id}/overnight-stays/{stay_id}/automation/{group}": {
      "put": {
        "tags": [
          "overnights"
        ],
        "summary": "Set Stay Automation",
        "operationId": "set_stay_automation_api_hikes__hike_id__overnight_stays__stay_id__automation__group__put",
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
            "name": "group",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Group"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/WandChange"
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
                  "$ref": "#/components/schemas/MapShareConfigurationRead"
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
    "/api/hike-imports/template-preview": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Preview Template",
        "operationId": "preview_template_api_hike_imports_template_preview_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PreparationInput"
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
                  "$ref": "#/components/schemas/PreparationPreview"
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
    "/api/hike-imports/{hike_id}/recording-template-preview": {
      "get": {
        "tags": [
          "hike imports"
        ],
        "summary": "Preview Recorded Template",
        "operationId": "preview_recorded_template_api_hike_imports__hike_id__recording_template_preview_get",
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
                  "$ref": "#/components/schemas/PreparationPreview"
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
    "/api/hike-imports/preview/{role}": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Preview Source",
        "operationId": "preview_source_api_hike_imports_preview__role__post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "role",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "planning",
                "recorded",
                "mapshare"
              ],
              "type": "string",
              "title": "Role"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RouteFile"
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
                  "$ref": "#/components/schemas/Preview"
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
                "$ref": "#/components/schemas/HikeCreation"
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
        },
        "security": [
          {
            "AdminBearer": []
          }
        ]
      }
    },
    "/api/hike-imports/{hike_id}/datasets": {
      "get": {
        "tags": [
          "hike imports"
        ],
        "summary": "Dataset State",
        "operationId": "dataset_state_api_hike_imports__hike_id__datasets_get",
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
                  "$ref": "#/components/schemas/DatasetState"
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
    "/api/hike-imports/{hike_id}/datasets/{role}": {
      "put": {
        "tags": [
          "hike imports"
        ],
        "summary": "Change Dataset",
        "operationId": "change_dataset_api_hike_imports__hike_id__datasets__role__put",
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
            "name": "role",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "recorded",
                "mapshare"
              ],
              "type": "string",
              "title": "Role"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/DatasetChange"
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
    "/api/hike-imports/{hike_id}/template": {
      "put": {
        "tags": [
          "hike imports"
        ],
        "summary": "Import Template",
        "operationId": "import_template_api_hike_imports__hike_id__template_put",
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
                "$ref": "#/components/schemas/TemplateImport"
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
    "/api/hike-imports/{hike_id}/unpublish": {
      "post": {
        "tags": [
          "hike imports"
        ],
        "summary": "Unpublish",
        "operationId": "unpublish_api_hike_imports__hike_id__unpublish_post",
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
    "/api/hikes/{hike_id}/translation-readiness": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Translation Readiness",
        "operationId": "get_translation_readiness_api_hikes__hike_id__translation_readiness_get",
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
                    "$ref": "#/components/schemas/TranslationBlocker"
                  },
                  "title": "Response Get Translation Readiness Api Hikes  Hike Id  Translation Readiness Get"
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
    "/api/hikes/{hike_id}/achievements/translations-missing": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Achievement Translations Missing",
        "operationId": "achievement_translations_missing_api_hikes__hike_id__achievements_translations_missing_get",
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
                  "type": "boolean",
                  "title": "Response Achievement Translations Missing Api Hikes  Hike Id  Achievements Translations Missing Get"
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
                    "multi_day",
                    "day",
                    "unknown"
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
    "/api/hikes/collection": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Public Collection",
        "operationId": "public_collection_api_hikes_collection_get",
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
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/CollectionHikeRead"
                  },
                  "title": "Response Public Collection Api Hikes Collection Get"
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
    "/api/hikes/collection-drafts": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Draft Collection",
        "operationId": "draft_collection_api_hikes_collection_drafts_get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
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
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/CollectionHikeRead"
                  },
                  "title": "Response Draft Collection Api Hikes Collection Drafts Get"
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
    "/api/hikes/collection-map": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Collection Map",
        "operationId": "collection_map_api_hikes_collection_map_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CollectionMapRead"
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
          },
          {
            "name": "include_announcement",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Include Announcement"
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
                "$ref": "#/components/schemas/HikeSectionPatch"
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
          },
          {
            "name": "confirm_route_replacement",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Confirm Route Replacement"
            }
          },
          {
            "name": "confirm_calendar_reset",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Confirm Calendar Reset"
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
    "/api/hikes/fallback/cover-image": {
      "get": {
        "tags": [
          "hikes"
        ],
        "summary": "Get Fallback Cover Image",
        "operationId": "get_fallback_cover_image_api_hikes_fallback_cover_image_get",
        "parameters": [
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
                  "type": "string",
                  "enum": [
                    "thumbnail"
                  ]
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
          },
          {
            "name": "terrain",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "lowland",
                "mountain"
              ],
              "type": "string",
              "default": "lowland",
              "title": "Terrain"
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
                  "type": "string",
                  "enum": [
                    "thumbnail"
                  ]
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
          },
          {
            "name": "include_page_content",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Include Page Content"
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
    "/api/hikes/{hike_id}/automation/preview": {
      "post": {
        "tags": [
          "hikes"
        ],
        "summary": "Preview Hike Automation",
        "operationId": "preview_hike_automation_api_hikes__hike_id__automation_preview_post",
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
                "$ref": "#/components/schemas/HikeAutomationEdits"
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
                  "$ref": "#/components/schemas/HikeAutomationPreview"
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
    "/api/hikes/{hike_id}/automation/{group}": {
      "put": {
        "tags": [
          "hikes"
        ],
        "summary": "Set Hike Automation",
        "operationId": "set_hike_automation_api_hikes__hike_id__automation__group__put",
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
            "name": "group",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Group"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/WandChange"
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
      }
    },
    "/api/hikes/{hike_id}/recalculate": {
      "post": {
        "tags": [
          "hikes"
        ],
        "summary": "Recalculate",
        "operationId": "recalculate_api_hikes__hike_id__recalculate_post",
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
            "required": true,
            "schema": {
              "type": "string",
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
        "x-admin-only": true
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
      },
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Create Collection",
        "operationId": "create_collection_api_track_collections_post",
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
                "$ref": "#/components/schemas/CreateTemplate"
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
                "$ref": "#/components/schemas/TemplatePatch"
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
    "/api/track-collections/{collection_id}/routes": {
      "get": {
        "tags": [
          "tracks"
        ],
        "summary": "Collection Stages",
        "operationId": "collection_stages_api_track_collections__collection_id__routes_get",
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
                  "$ref": "#/components/schemas/Page_CollectionStage_"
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
    "/api/track-collections/{collection_id}/publication": {
      "put": {
        "tags": [
          "tracks"
        ],
        "summary": "Set Template Publication",
        "operationId": "set_template_publication_api_track_collections__collection_id__publication_put",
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
                "$ref": "#/components/schemas/TemplatePublication"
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
      }
    },
    "/api/track-collections/{collection_id}/duplicate": {
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Duplicate Collection",
        "operationId": "duplicate_collection_api_track_collections__collection_id__duplicate_post",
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
                "$ref": "#/components/schemas/TemplateOwner"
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
    "/api/track-collections/{collection_id}/promote": {
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Promote Collection",
        "operationId": "promote_collection_api_track_collections__collection_id__promote_post",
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
        }
      }
    },
    "/api/track-collections/{collection_id}/stages": {
      "post": {
        "tags": [
          "tracks"
        ],
        "summary": "Add Template Stage",
        "operationId": "add_template_stage_api_track_collections__collection_id__stages_post",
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
                "$ref": "#/components/schemas/RouteFile"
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
    "/api/track-collections/{collection_id}/stages/{stage_id}/geometry": {
      "put": {
        "tags": [
          "tracks"
        ],
        "summary": "Replace Stage Geometry",
        "operationId": "replace_stage_geometry_api_track_collections__collection_id__stages__stage_id__geometry_put",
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
            "name": "stage_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stage Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RouteFile"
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
      }
    },
    "/api/track-collections/{collection_id}/stages/{stage_id}": {
      "delete": {
        "tags": [
          "tracks"
        ],
        "summary": "Remove Template Stage",
        "operationId": "remove_template_stage_api_track_collections__collection_id__stages__stage_id__delete",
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
            "name": "stage_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Stage Id"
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
        }
      }
    },
    "/api/track-collections/{collection_id}/itinerary-order": {
      "put": {
        "tags": [
          "tracks"
        ],
        "summary": "Save Stage Order",
        "operationId": "save_stage_order_api_track_collections__collection_id__itinerary_order_put",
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
                "$ref": "#/components/schemas/StageOrder"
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
      }
    },
    "/api/locations/collection": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Collection",
        "operationId": "collection_api_locations_collection_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "cs",
                "en",
                "sv"
              ],
              "type": "string",
              "default": "en",
              "title": "Locale"
            }
          },
          {
            "name": "country",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "default": [],
              "title": "Country"
            }
          },
          {
            "name": "kind",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "$ref": "#/components/schemas/LocationKind"
              },
              "default": [],
              "title": "Kind"
            }
          },
          {
            "name": "terrain",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "$ref": "#/components/schemas/Terrain"
              },
              "default": [],
              "title": "Terrain"
            }
          },
          {
            "name": "waymarking",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "$ref": "#/components/schemas/Waymarking"
              },
              "default": [],
              "title": "Waymarking"
            }
          },
          {
            "name": "min_public_transport",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "integer",
                  "maximum": 10,
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "title": "Min Public Transport"
            }
          },
          {
            "name": "min_facilities",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "integer",
                  "maximum": 10,
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "title": "Min Facilities"
            }
          },
          {
            "name": "min_maintenance",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "integer",
                  "maximum": 10,
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "title": "Min Maintenance"
            }
          },
          {
            "name": "min_resupplies",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "integer",
                  "maximum": 10,
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "title": "Min Resupplies"
            }
          },
          {
            "name": "max_difficulty",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "type": "integer",
                  "maximum": 10,
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "title": "Max Difficulty"
            }
          },
          {
            "name": "overnight_options",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "$ref": "#/components/schemas/AccommodationType"
              },
              "default": [],
              "title": "Overnight Options"
            }
          },
          {
            "name": "water_sources",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "$ref": "#/components/schemas/WaterSourceType"
              },
              "default": [],
              "title": "Water Sources"
            }
          },
          {
            "name": "hiking_months",
            "in": "query",
            "required": false,
            "schema": {
              "type": "array",
              "items": {
                "type": "integer",
                "maximum": 12,
                "minimum": 1
              },
              "default": [],
              "title": "Hiking Months"
            }
          },
          {
            "name": "cards_only",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Cards Only"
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
                    "$ref": "#/components/schemas/Destination"
                  },
                  "title": "Response Collection Api Locations Collection Get"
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
    "/api/locations/collection-geometry": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Collection Geometry",
        "operationId": "collection_geometry_api_locations_collection_geometry_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "cs",
                "en",
                "sv"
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
                  "type": "object",
                  "additionalProperties": {
                    "anyOf": [
                      {
                        "$ref": "#/components/schemas/AreaGeometry"
                      },
                      {
                        "$ref": "#/components/schemas/TrailGeometry"
                      }
                    ]
                  },
                  "propertyNames": {
                    "format": "uuid"
                  },
                  "title": "Response Collection Geometry Api Locations Collection Geometry Get"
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
    "/api/locations/recommendations": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Recommended Locations",
        "operationId": "recommended_locations_api_locations_recommendations_get",
        "parameters": [
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "cs",
                "en",
                "sv"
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
                  "$ref": "#/components/schemas/Recommendations"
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
    "/api/locations/{location_id}/destination": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Destination",
        "operationId": "destination_api_locations__location_id__destination_get",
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
              "enum": [
                "cs",
                "en",
                "sv"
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
                  "$ref": "#/components/schemas/Destination"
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
    "/api/locations/{location_id}/preview": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Preview Destination",
        "operationId": "preview_destination_api_locations__location_id__preview_get",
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
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "cs",
                "en",
                "sv"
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
                  "$ref": "#/components/schemas/Destination"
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
    "/api/locations/{location_id}/availability": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Availability",
        "operationId": "availability_api_locations__location_id__availability_get",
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
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationAvailability"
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
    "/api/locations/{location_id}/photos": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Location Gallery",
        "operationId": "location_gallery_api_locations__location_id__photos_get",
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
              "enum": [
                "en",
                "cs",
                "sv"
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
                  "$ref": "#/components/schemas/LocationGallery"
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
        "summary": "Upload",
        "operationId": "upload_api_locations__location_id__photos_post",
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
          "201": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationPhotoRead"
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
    "/api/locations/{location_id}/photos/{photo_id}": {
      "patch": {
        "tags": [
          "locations"
        ],
        "summary": "Edit Text",
        "operationId": "edit_text_api_locations__location_id__photos__photo_id__patch",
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
            "name": "source_id",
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
              "title": "Source Id"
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
                "$ref": "#/components/schemas/TranslatedSectionPatch"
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
                  "$ref": "#/components/schemas/LocationPhotoRead"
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
        "summary": "Delete Upload",
        "operationId": "delete_upload_api_locations__location_id__photos__photo_id__delete",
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
            "name": "was_cover",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Was Cover"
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
    "/api/locations/{location_id}/photos/order": {
      "put": {
        "tags": [
          "locations"
        ],
        "summary": "Reorder",
        "operationId": "reorder_api_locations__location_id__photos_order_put",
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
                "$ref": "#/components/schemas/LocationPhotoOrder"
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
    "/api/locations/{location_id}/photos/selection": {
      "put": {
        "tags": [
          "locations"
        ],
        "summary": "Save Selection",
        "operationId": "save_selection_api_locations__location_id__photos_selection_put",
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
                "$ref": "#/components/schemas/LocationSelection"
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
    "/api/locations/{location_id}/photos/{photo_id}/original": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Original",
        "operationId": "original_api_locations__location_id__photos__photo_id__original_get",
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
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {}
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
    "/api/locations/{location_id}/photos/{photo_id}/images/{variant}/{digest}": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Image",
        "operationId": "image_api_locations__location_id__photos__photo_id__images__variant___digest__get",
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
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "en",
                "cs",
                "sv"
              ],
              "type": "string",
              "default": "en",
              "title": "Locale"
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
    "/api/locations/{location_id}/cover-image": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Location Cover",
        "operationId": "location_cover_api_locations__location_id__cover_image_get",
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
            "name": "variant",
            "in": "query",
            "required": false,
            "schema": {
              "anyOf": [
                {
                  "enum": [
                    "thumbnail",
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
          },
          {
            "name": "locale",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "en",
                "cs",
                "sv"
              ],
              "type": "string",
              "default": "en",
              "title": "Locale"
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
                "$ref": "#/components/schemas/LocationCreate"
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
                  "$ref": "#/components/schemas/LocationDetailRead"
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
                  "$ref": "#/components/schemas/LocationDetailRead"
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
                "$ref": "#/components/schemas/TranslatedSectionPatch"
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
                  "$ref": "#/components/schemas/LocationDetailRead"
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
                  "$ref": "#/components/schemas/LocationDetailRead"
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
    "/api/locations/{location_id}/publication": {
      "get": {
        "tags": [
          "locations"
        ],
        "summary": "Location Publication Options",
        "operationId": "location_publication_options_api_locations__location_id__publication_get",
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
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PublicationOptions"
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
          "locations"
        ],
        "summary": "Set Location Publication",
        "operationId": "set_location_publication_api_locations__location_id__publication_post",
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
                "$ref": "#/components/schemas/LocationPublication"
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
                  "$ref": "#/components/schemas/LocationDetailRead"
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
          },
          {
            "name": "draft_only",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Draft Only"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationDetailRead"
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
          },
          {
            "name": "draft_only",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Draft Only"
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
    "/api/locations/{location_id}/polygon": {
      "put": {
        "tags": [
          "locations"
        ],
        "summary": "Upload Polygon",
        "operationId": "upload_polygon_api_locations__location_id__polygon_put",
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
            "name": "filename",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "minLength": 1,
              "maxLength": 255,
              "pattern": "^[^/\\\\\\x00-\\x1f]+$",
              "title": "Filename"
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
          },
          {
            "name": "optimize",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Optimize"
            }
          },
          {
            "name": "draft_only",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Draft Only"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LocationDetailRead"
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
          "locations"
        ],
        "summary": "Remove Polygon",
        "operationId": "remove_polygon_api_locations__location_id__polygon_delete",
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
            "required": true,
            "schema": {
              "type": "string",
              "title": "Expected"
            }
          },
          {
            "name": "draft_only",
            "in": "query",
            "required": false,
            "schema": {
              "type": "boolean",
              "default": false,
              "title": "Draft Only"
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
                "$ref": "#/components/schemas/TranslatedSectionPatch"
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
                "$ref": "#/components/schemas/AchievementCreate"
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
    "/api/translations/normalize": {
      "post": {
        "tags": [
          "translations"
        ],
        "summary": "Normalize Translations",
        "operationId": "normalize_translations_api_translations_normalize_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "items": {
                  "$ref": "#/components/schemas/NormalizeTranslation"
                },
                "type": "array",
                "maxItems": 64,
                "minItems": 1,
                "title": "Inputs"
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
                  "items": {
                    "$ref": "#/components/schemas/NormalizedTranslation"
                  },
                  "type": "array",
                  "title": "Response Normalize Translations Api Translations Normalize Post"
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
    "/api/translations/fields/{kind}/{name}/{owner_id}": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "Get Field Translations",
        "operationId": "get_field_translations_api_translations_fields__kind___name___owner_id__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "kind",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Kind"
            }
          },
          {
            "name": "name",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Name"
            }
          },
          {
            "name": "owner_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Owner Id"
            }
          },
          {
            "name": "source_id",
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
              "title": "Source Id"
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
                    "$ref": "#/components/schemas/FieldTranslationRead"
                  },
                  "title": "Response Get Field Translations Api Translations Fields  Kind   Name   Owner Id  Get"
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
          "translations"
        ],
        "summary": "Update Field Translations",
        "operationId": "update_field_translations_api_translations_fields__kind___name___owner_id__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "kind",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Kind"
            }
          },
          {
            "name": "name",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Name"
            }
          },
          {
            "name": "owner_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Owner Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/FieldTranslationBatch"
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
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/FieldTranslationRead"
                  },
                  "title": "Response Update Field Translations Api Translations Fields  Kind   Name   Owner Id  Patch"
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
    "/api/translations/fields/{kind}/{name}/{owner_id}/{locale}": {
      "patch": {
        "tags": [
          "translations"
        ],
        "summary": "Update Field Translation",
        "operationId": "update_field_translation_api_translations_fields__kind___name___owner_id___locale__patch",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "kind",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Kind"
            }
          },
          {
            "name": "name",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Name"
            }
          },
          {
            "name": "owner_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Owner Id"
            }
          },
          {
            "name": "locale",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "en",
                "sv"
              ],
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
          },
          {
            "name": "source_id",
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
              "title": "Source Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/FieldTranslationWrite"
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
                  "$ref": "#/components/schemas/FieldTranslationRead"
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
    "/api/translations/editorial-counts": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "Editorial Counts",
        "operationId": "editorial_counts_api_translations_editorial_counts_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/EditorialCounts"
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
    "/api/translations/editorial/{queue}": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "Editorial Focus",
        "operationId": "editorial_focus_api_translations_editorial__queue__get",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "queue",
            "in": "path",
            "required": true,
            "schema": {
              "enum": [
                "manual",
                "review"
              ],
              "type": "string",
              "title": "Queue"
            }
          },
          {
            "name": "focus",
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
              "title": "Focus"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/EditorialFocus"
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
    "/api/translations/models/submit": {
      "post": {
        "tags": [
          "translations"
        ],
        "summary": "Submit Model",
        "operationId": "submit_model_api_translations_models_submit_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/BatchRequest"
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
                  "$ref": "#/components/schemas/Submission"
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
    "/api/translations/processing/submissions": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "Submission History",
        "operationId": "submission_history_api_translations_processing_submissions_get",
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
              "maximum": 50,
              "minimum": 1,
              "default": 20,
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
                  "$ref": "#/components/schemas/Page_ModelProgress_"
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
    "/api/translations/processing": {
      "get": {
        "tags": [
          "translations"
        ],
        "summary": "Processing",
        "operationId": "processing_api_translations_processing_get",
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
              "default": 30,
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
          },
          {
            "name": "scope",
            "in": "query",
            "required": false,
            "schema": {
              "enum": [
                "all",
                "current",
                "history",
                "attention"
              ],
              "type": "string",
              "default": "all",
              "title": "Scope"
            }
          },
          {
            "name": "submission_id",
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
              "title": "Submission Id"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProcessingRead"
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
    "/api/translations/processing/{job_id}/retry": {
      "post": {
        "tags": [
          "translations"
        ],
        "summary": "Retry Job",
        "operationId": "retry_job_api_translations_processing__job_id__retry_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "job_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Job Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RetryRequest"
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
                  "$ref": "#/components/schemas/Submission"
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
    "/api/translations/models": {
      "get": {
        "tags": [
          "translation configuration"
        ],
        "summary": "Translation Models",
        "operationId": "translation_models_api_translations_models_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ModelCatalog"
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
    "/api/translations/configurations": {
      "get": {
        "tags": [
          "translation configuration"
        ],
        "summary": "List Configurations",
        "operationId": "list_configurations_api_translations_configurations_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "items": {
                    "$ref": "#/components/schemas/TranslationConfigurationRead"
                  },
                  "type": "array",
                  "title": "Response List Configurations Api Translations Configurations Get"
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
      "post": {
        "tags": [
          "translation configuration"
        ],
        "summary": "Create Configuration",
        "operationId": "create_configuration_api_translations_configurations_post",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TranslationConfigurationWrite"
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
                  "$ref": "#/components/schemas/TranslationConfigurationRead"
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
    "/api/translations/configurations/{configuration_id}": {
      "put": {
        "tags": [
          "translation configuration"
        ],
        "summary": "Edit Configuration",
        "operationId": "edit_configuration_api_translations_configurations__configuration_id__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "configuration_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Configuration Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TranslationConfigurationWrite"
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
                  "$ref": "#/components/schemas/TranslationConfigurationRead"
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
          "translation configuration"
        ],
        "summary": "Delete Configuration",
        "operationId": "delete_configuration_api_translations_configurations__configuration_id__delete",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "configuration_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Configuration Id"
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
    "/api/translations/configurations/{configuration_id}/duplicate": {
      "post": {
        "tags": [
          "translation configuration"
        ],
        "summary": "Duplicate Configuration",
        "operationId": "duplicate_configuration_api_translations_configurations__configuration_id__duplicate_post",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "configuration_id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid",
              "title": "Configuration Id"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/DuplicateConfiguration"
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
                  "$ref": "#/components/schemas/TranslationConfigurationRead"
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
    "/api/translations/policies": {
      "get": {
        "tags": [
          "translation configuration"
        ],
        "summary": "List Policies",
        "operationId": "list_policies_api_translations_policies_get",
        "responses": {
          "200": {
            "description": "Successful Response",
            "content": {
              "application/json": {
                "schema": {
                  "items": {
                    "$ref": "#/components/schemas/FieldPolicyRead"
                  },
                  "type": "array",
                  "title": "Response List Policies Api Translations Policies Get"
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
          "translation configuration"
        ],
        "summary": "Edit Field Assignments",
        "operationId": "edit_field_assignments_api_translations_policies_put",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "items": {
                  "$ref": "#/components/schemas/FieldPolicyChange"
                },
                "type": "array",
                "title": "Changes"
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
                  "items": {
                    "$ref": "#/components/schemas/FieldPolicyRead"
                  },
                  "type": "array",
                  "title": "Response Edit Field Assignments Api Translations Policies Put"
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
    "/api/translations/policies/{kind}/{name}": {
      "put": {
        "tags": [
          "translation configuration"
        ],
        "summary": "Edit Policy",
        "operationId": "edit_policy_api_translations_policies__kind___name__put",
        "security": [
          {
            "AdminBearer": []
          }
        ],
        "parameters": [
          {
            "name": "kind",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Kind"
            }
          },
          {
            "name": "name",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "title": "Name"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/FieldPolicyWrite"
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
                  "$ref": "#/components/schemas/FieldPolicyRead"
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
      "AchievementCreate": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
          },
          "hike_id": {
            "type": "string",
            "format": "uuid",
            "title": "Hike Id"
          },
          "icon": {
            "type": "string",
            "maxLength": 80,
            "minLength": 1,
            "title": "Icon"
          },
          "sort_order": {
            "type": "integer",
            "minimum": 0,
            "title": "Sort Order",
            "default": 0
          },
          "source": {
            "$ref": "#/components/schemas/AchievementSource"
          }
        },
        "type": "object",
        "required": [
          "hike_id",
          "icon",
          "source"
        ],
        "title": "AchievementCreate"
      },
      "AchievementRead": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
          },
          "title": {
            "type": "string",
            "title": "Title",
            "x-managed-translation": {
              "field_type": "achievement.title",
              "long": false,
              "max_length": 200
            }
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
            "title": "Description",
            "x-managed-translation": {
              "field_type": "achievement.description",
              "long": false
            }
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
            "type": "string",
            "title": "Icon"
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
      "AchievementSource": {
        "properties": {
          "title": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Title",
            "x-managed-translation": {
              "field_type": "achievement.title",
              "long": false,
              "max_length": 200
            }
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
            "title": "Description",
            "x-managed-translation": {
              "field_type": "achievement.description",
              "long": false
            }
          }
        },
        "type": "object",
        "required": [
          "title"
        ],
        "title": "AchievementSource"
      },
      "AchievementWrite": {
        "properties": {
          "hike_id": {
            "type": "string",
            "format": "uuid",
            "title": "Hike Id"
          },
          "icon": {
            "type": "string",
            "maxLength": 80,
            "minLength": 1,
            "title": "Icon"
          },
          "sort_order": {
            "type": "integer",
            "minimum": 0,
            "title": "Sort Order",
            "default": 0
          },
          "source": {
            "$ref": "#/components/schemas/AchievementSource"
          }
        },
        "type": "object",
        "required": [
          "hike_id",
          "icon",
          "source"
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
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "country_codes": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Country Codes"
          },
          "has_published_hikes": {
            "type": "boolean",
            "title": "Has Published Hikes"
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
          },
          "single_hike": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/NamedLocationLink"
              },
              {
                "type": "null"
              }
            ]
          },
          "single_track_collection": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/NamedLocationLink"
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
          "kind",
          "published",
          "has_published_hikes"
        ],
        "title": "AdminLocationRow"
      },
      "AdminStageRead": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "pending",
              "completed"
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
          "label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Label"
          },
          "route_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Route Name"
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
          },
          "automation": {
            "additionalProperties": {
              "$ref": "#/components/schemas/StageWand"
            },
            "type": "object",
            "title": "Automation"
          },
          "automatic_status": {
            "type": "string",
            "enum": [
              "pending",
              "completed"
            ],
            "title": "Automatic Status"
          },
          "automatic_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Automatic At"
          },
          "automatic_source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Automatic Source"
          },
          "recorded_crossing_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Recorded Crossing At"
          },
          "inreach_crossing_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Inreach Crossing At"
          },
          "inreach_source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Inreach Source"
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
          "override",
          "automation",
          "automatic_status"
        ],
        "title": "AdminStageRead"
      },
      "AreaGeometry": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "default": "Polygon",
            "enum": [
              "Polygon"
            ]
          },
          "coordinates": {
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
            "title": "Coordinates"
          }
        },
        "type": "object",
        "required": [
          "coordinates"
        ],
        "title": "AreaGeometry"
      },
      "AssociatedHike": {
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
          },
          "status": {
            "$ref": "#/components/schemas/HikeStatus"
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
          }
        },
        "type": "object",
        "required": [
          "id",
          "title",
          "slug",
          "status",
          "actual_end_at",
          "time_zone"
        ],
        "title": "AssociatedHike"
      },
      "BatchRequest": {
        "properties": {
          "model": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "title": "Model"
          },
          "confirm_paid": {
            "type": "boolean",
            "title": "Confirm Paid",
            "enum": [
              true
            ]
          },
          "authorized_count": {
            "type": "integer",
            "minimum": 1,
            "title": "Authorized Count"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "model",
          "confirm_paid",
          "authorized_count"
        ],
        "title": "BatchRequest"
      },
      "BulkWandChange": {
        "properties": {
          "enabled": {
            "type": "boolean",
            "title": "Enabled"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "enabled"
        ],
        "title": "BulkWandChange"
      },
      "CollectionHikeRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "status": {
            "$ref": "#/components/schemas/HikeStatus"
          },
          "category": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "long_distance",
                  "multi_day",
                  "day"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Category"
          },
          "title": {
            "type": "string",
            "title": "Title"
          },
          "slug": {
            "type": "string",
            "title": "Slug"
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
          "location_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Name"
          },
          "location_is_mountain": {
            "type": "boolean",
            "title": "Location Is Mountain",
            "default": false
          },
          "hiking_locality": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hiking Locality"
          },
          "country_codes": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Country Codes"
          },
          "start": {
            "anyOf": [
              {
                "items": {
                  "type": "number"
                },
                "type": "array",
                "maxItems": 2,
                "minItems": 2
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
                "items": {
                  "type": "number"
                },
                "type": "array",
                "maxItems": 2,
                "minItems": 2
              },
              {
                "type": "null"
              }
            ],
            "title": "End"
          },
          "start_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Name"
          },
          "end_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Name"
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
          "duration_minutes": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duration Minutes"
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
          }
        },
        "type": "object",
        "required": [
          "id",
          "published",
          "status",
          "category",
          "title",
          "slug",
          "geographic_label",
          "location_name",
          "country_codes",
          "start",
          "end",
          "start_name",
          "end_name",
          "start_at",
          "end_at",
          "actual_end_at",
          "time_zone",
          "distance_km",
          "duration_minutes",
          "cover_sources"
        ],
        "title": "CollectionHikeRead"
      },
      "CollectionMapRead": {
        "properties": {
          "style": {
            "additionalProperties": true,
            "type": "object",
            "title": "Style"
          },
          "tokens": {
            "additionalProperties": {
              "type": "string"
            },
            "type": "object",
            "title": "Tokens"
          }
        },
        "type": "object",
        "required": [
          "style",
          "tokens"
        ],
        "title": "CollectionMapRead"
      },
      "CollectionStage": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          },
          "route_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Route Name"
          },
          "label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Label"
          },
          "reverse_label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Reverse Label"
          },
          "stage": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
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
          "position",
          "route_name",
          "label",
          "reverse_label",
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
      "ConfigurationLink": {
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
        "title": "ConfigurationLink"
      },
      "ConfiguredModel": {
        "properties": {
          "id": {
            "type": "string",
            "title": "Id"
          },
          "compatible": {
            "type": "boolean",
            "title": "Compatible"
          },
          "available": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Available"
          },
          "shutdown_date": {
            "anyOf": [
              {
                "type": "string",
                "format": "date"
              },
              {
                "type": "null"
              }
            ],
            "title": "Shutdown Date"
          },
          "reasoning_efforts": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Reasoning Efforts"
          },
          "configurations": {
            "items": {
              "$ref": "#/components/schemas/ConfigurationLink"
            },
            "type": "array",
            "title": "Configurations"
          }
        },
        "type": "object",
        "required": [
          "id",
          "compatible",
          "available",
          "shutdown_date",
          "reasoning_efforts",
          "configurations"
        ],
        "title": "ConfiguredModel"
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
      "CreateTemplate": {
        "properties": {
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
          "location_id": {
            "type": "string",
            "format": "uuid",
            "title": "Location Id"
          },
          "name": {
            "type": "string",
            "maxLength": 300,
            "title": "Name",
            "default": ""
          },
          "file": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "orientation": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "preserve",
                  "reverse"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Orientation"
          }
        },
        "type": "object",
        "required": [
          "location_id"
        ],
        "title": "CreateTemplate"
      },
      "CredentialCreate": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 100,
            "minLength": 1,
            "title": "Name"
          },
          "permissions": {
            "items": {
              "$ref": "#/components/schemas/Permission"
            },
            "type": "array",
            "maxItems": 6,
            "minItems": 1,
            "title": "Permissions"
          },
          "expires_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expires At"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "name",
          "permissions"
        ],
        "title": "CredentialCreate"
      },
      "CredentialRead": {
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
          "permissions": {
            "items": {
              "$ref": "#/components/schemas/Permission"
            },
            "type": "array",
            "title": "Permissions"
          },
          "expires_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expires At"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "title": "Created At"
          },
          "last_used_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Used At"
          },
          "revoked_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Revoked At"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "permissions",
          "expires_at",
          "created_at",
          "last_used_at",
          "revoked_at"
        ],
        "title": "CredentialRead"
      },
      "DatasetChange": {
        "properties": {
          "request_id": {
            "type": "string",
            "format": "uuid",
            "title": "Request Id"
          },
          "file": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "expected": {
            "type": "string",
            "title": "Expected"
          }
        },
        "type": "object",
        "required": [
          "request_id",
          "expected"
        ],
        "title": "DatasetChange"
      },
      "DatasetEdits": {
        "properties": {
          "request_id": {
            "type": "string",
            "format": "uuid",
            "title": "Request Id"
          },
          "expected": {
            "type": "string",
            "title": "Expected"
          },
          "recorded": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "mapshare": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "request_id",
          "expected"
        ],
        "title": "DatasetEdits"
      },
      "DatasetOutcome": {
        "properties": {
          "points": {
            "type": "integer",
            "title": "Points"
          },
          "duplicates": {
            "type": "integer",
            "title": "Duplicates"
          },
          "excluded": {
            "type": "integer",
            "title": "Excluded"
          },
          "removed": {
            "type": "boolean",
            "title": "Removed"
          }
        },
        "type": "object",
        "required": [
          "points",
          "duplicates",
          "excluded",
          "removed"
        ],
        "title": "DatasetOutcome"
      },
      "DatasetState": {
        "properties": {
          "recorded": {
            "type": "boolean",
            "title": "Recorded"
          },
          "mapshare": {
            "type": "boolean",
            "title": "Mapshare"
          },
          "mapshare_locked": {
            "type": "boolean",
            "title": "Mapshare Locked"
          },
          "recorded_original": {
            "type": "boolean",
            "title": "Recorded Original",
            "default": false
          },
          "mapshare_original": {
            "type": "boolean",
            "title": "Mapshare Original",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "recorded",
          "mapshare",
          "mapshare_locked"
        ],
        "title": "DatasetState"
      },
      "Destination": {
        "properties": {
          "location": {
            "$ref": "#/components/schemas/LocationRead"
          },
          "terrain": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Terrain"
              },
              {
                "type": "null"
              }
            ]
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
          "cover_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Cover Id"
          },
          "cover_url": {
            "type": "string",
            "title": "Cover Url"
          },
          "featured": {
            "items": {
              "$ref": "#/components/schemas/LocationPhotoRead"
            },
            "type": "array",
            "title": "Featured",
            "default": []
          },
          "gallery_url": {
            "type": "string",
            "title": "Gallery Url"
          },
          "gallery_count": {
            "type": "integer",
            "title": "Gallery Count",
            "default": 0
          },
          "hikes": {
            "items": {
              "$ref": "#/components/schemas/AssociatedHike"
            },
            "type": "array",
            "title": "Hikes",
            "default": []
          },
          "geometry": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/AreaGeometry"
              },
              {
                "$ref": "#/components/schemas/TrailGeometry"
              },
              {
                "type": "null"
              }
            ],
            "title": "Geometry"
          },
          "area_m2": {
            "anyOf": [
              {
                "type": "number"
              },
              {
                "type": "null"
              }
            ],
            "title": "Area M2"
          },
          "matches": {
            "type": "boolean",
            "title": "Matches",
            "default": true
          },
          "failures": {
            "items": {
              "$ref": "#/components/schemas/FailedCriterion"
            },
            "type": "array",
            "title": "Failures",
            "default": []
          }
        },
        "type": "object",
        "required": [
          "location",
          "terrain",
          "waymarking",
          "cover_url",
          "gallery_url",
          "area_m2"
        ],
        "title": "Destination"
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
      "DuplicateConfiguration": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "title": "Name"
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "DuplicateConfiguration"
      },
      "EditorialCounts": {
        "properties": {
          "ai": {
            "type": "integer",
            "title": "Ai"
          },
          "manual": {
            "type": "integer",
            "title": "Manual"
          },
          "review": {
            "type": "integer",
            "title": "Review"
          },
          "models": {
            "items": {
              "$ref": "#/components/schemas/ModelCount"
            },
            "type": "array",
            "title": "Models"
          },
          "processing_signal": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "error",
                  "warning"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Processing Signal"
          }
        },
        "type": "object",
        "required": [
          "ai",
          "manual",
          "review",
          "models"
        ],
        "title": "EditorialCounts"
      },
      "EditorialFocus": {
        "properties": {
          "item": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/EditorialItem"
              },
              {
                "type": "null"
              }
            ]
          },
          "other_target": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/FieldTranslationRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "previous": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Previous"
          },
          "next": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Next"
          },
          "position": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Position"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          }
        },
        "type": "object",
        "required": [
          "item",
          "previous",
          "next",
          "position",
          "total"
        ],
        "title": "EditorialFocus"
      },
      "EditorialItem": {
        "properties": {
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "owner_id": {
            "type": "string",
            "format": "uuid",
            "title": "Owner Id"
          },
          "locale": {
            "type": "string",
            "enum": [
              "en",
              "sv"
            ],
            "title": "Locale"
          },
          "locale_enabled": {
            "type": "boolean",
            "title": "Locale Enabled",
            "default": true
          },
          "publication_required": {
            "type": "boolean",
            "title": "Publication Required",
            "default": true
          },
          "label": {
            "type": "string",
            "title": "Label"
          },
          "long": {
            "type": "boolean",
            "title": "Long"
          },
          "source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source"
          },
          "target": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target"
          },
          "article_source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source"
          },
          "source_fingerprint": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Fingerprint"
          },
          "source_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Revision"
          },
          "target_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Revision"
          },
          "source_changed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Changed At"
          },
          "target_changed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Changed At"
          },
          "availability": {
            "type": "string",
            "enum": [
              "not_applicable",
              "missing",
              "available"
            ],
            "title": "Availability"
          },
          "freshness": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "current",
                  "outdated"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Freshness"
          },
          "protected": {
            "type": "boolean",
            "title": "Protected"
          },
          "approved": {
            "type": "boolean",
            "title": "Approved"
          },
          "retranslation_requested": {
            "type": "boolean",
            "title": "Retranslation Requested"
          },
          "source_review_required": {
            "type": "boolean",
            "title": "Source Review Required"
          },
          "provider": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Provider"
          },
          "model": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Model"
          },
          "configuration_fingerprint": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Fingerprint"
          },
          "generated_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Generated At"
          },
          "configuration_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Id"
          },
          "configuration_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Name"
          },
          "processing": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "queued",
                  "running",
                  "failed"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Processing"
          },
          "failure": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Failure"
          },
          "protection_locked": {
            "type": "boolean",
            "title": "Protection Locked",
            "default": false
          },
          "key": {
            "type": "string",
            "title": "Key"
          },
          "owner": {
            "$ref": "#/components/schemas/TranslationOwnerRead"
          }
        },
        "type": "object",
        "required": [
          "field_type",
          "owner_id",
          "locale",
          "label",
          "long",
          "source",
          "target",
          "source_fingerprint",
          "source_revision",
          "target_revision",
          "source_changed_at",
          "target_changed_at",
          "availability",
          "freshness",
          "protected",
          "approved",
          "retranslation_requested",
          "source_review_required",
          "provider",
          "model",
          "configuration_fingerprint",
          "generated_at",
          "key",
          "owner"
        ],
        "title": "EditorialItem"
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
      "EventPage": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/EventRead"
            },
            "type": "array",
            "title": "Items"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total"
        ],
        "title": "EventPage"
      },
      "EventRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "occurred_at": {
            "type": "string",
            "format": "date-time",
            "title": "Occurred At"
          },
          "environment": {
            "type": "string",
            "title": "Environment"
          },
          "credential_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Credential Id"
          },
          "credential_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Credential Name"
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
          "hike_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Name"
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
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Name"
          },
          "location_kind": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Location Kind"
          },
          "item_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Item Id"
          },
          "operation": {
            "type": "string",
            "title": "Operation"
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Operation Id"
          },
          "field": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Field"
          },
          "locales": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Locales"
          },
          "outcome": {
            "type": "string",
            "title": "Outcome"
          },
          "reason": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Reason"
          }
        },
        "type": "object",
        "required": [
          "id",
          "occurred_at",
          "environment",
          "credential_id",
          "credential_name",
          "hike_id",
          "hike_name",
          "location_id",
          "location_name",
          "location_kind",
          "item_id",
          "operation",
          "operation_id",
          "field",
          "locales",
          "outcome",
          "reason"
        ],
        "title": "EventRead"
      },
      "FailedCriterion": {
        "properties": {
          "criterion": {
            "type": "string",
            "enum": [
              "country",
              "kind",
              "terrain",
              "waymarking",
              "public_transport",
              "facilities",
              "maintenance",
              "resupplies",
              "difficulty",
              "overnight_options",
              "water_sources",
              "hiking_months"
            ],
            "title": "Criterion"
          },
          "reason": {
            "type": "string",
            "enum": [
              "unknown",
              "not_applicable",
              "unrated",
              "unavailable",
              "outside_range",
              "not_selected"
            ],
            "title": "Reason"
          },
          "missing": {
            "items": {
              "anyOf": [
                {
                  "type": "integer"
                },
                {
                  "type": "string"
                }
              ]
            },
            "type": "array",
            "title": "Missing",
            "default": []
          }
        },
        "type": "object",
        "required": [
          "criterion",
          "reason"
        ],
        "title": "FailedCriterion"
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
      "FieldPolicyChange": {
        "properties": {
          "configuration_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Id"
          },
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "expected": {
            "$ref": "#/components/schemas/FieldPolicyWrite"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "configuration_id",
          "field_type",
          "expected"
        ],
        "title": "FieldPolicyChange"
      },
      "FieldPolicyRead": {
        "properties": {
          "configuration_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Id"
          },
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "label": {
            "type": "string",
            "title": "Label"
          },
          "long": {
            "type": "boolean",
            "title": "Long"
          },
          "searchable": {
            "type": "boolean",
            "title": "Searchable"
          },
          "owner_type": {
            "type": "string",
            "title": "Owner Type"
          },
          "active": {
            "type": "boolean",
            "title": "Active",
            "default": false
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "configuration_id",
          "field_type",
          "label",
          "long",
          "searchable",
          "owner_type"
        ],
        "title": "FieldPolicyRead"
      },
      "FieldPolicyWrite": {
        "properties": {
          "configuration_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Id"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "configuration_id"
        ],
        "title": "FieldPolicyWrite"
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
          "label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Label"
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
          "label",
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
      "FieldTranslationBatch": {
        "properties": {
          "changes": {
            "items": {
              "$ref": "#/components/schemas/LocaleTranslationWrite"
            },
            "type": "array",
            "maxItems": 2,
            "minItems": 1,
            "title": "Changes"
          }
        },
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "FieldTranslationBatch"
      },
      "FieldTranslationRead": {
        "properties": {
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "owner_id": {
            "type": "string",
            "format": "uuid",
            "title": "Owner Id"
          },
          "locale": {
            "type": "string",
            "enum": [
              "en",
              "sv"
            ],
            "title": "Locale"
          },
          "locale_enabled": {
            "type": "boolean",
            "title": "Locale Enabled",
            "default": true
          },
          "publication_required": {
            "type": "boolean",
            "title": "Publication Required",
            "default": true
          },
          "label": {
            "type": "string",
            "title": "Label"
          },
          "long": {
            "type": "boolean",
            "title": "Long"
          },
          "source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source"
          },
          "target": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target"
          },
          "article_source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source"
          },
          "source_fingerprint": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Fingerprint"
          },
          "source_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Revision"
          },
          "target_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Revision"
          },
          "source_changed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Changed At"
          },
          "target_changed_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Changed At"
          },
          "availability": {
            "type": "string",
            "enum": [
              "not_applicable",
              "missing",
              "available"
            ],
            "title": "Availability"
          },
          "freshness": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "current",
                  "outdated"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Freshness"
          },
          "protected": {
            "type": "boolean",
            "title": "Protected"
          },
          "approved": {
            "type": "boolean",
            "title": "Approved"
          },
          "retranslation_requested": {
            "type": "boolean",
            "title": "Retranslation Requested"
          },
          "source_review_required": {
            "type": "boolean",
            "title": "Source Review Required"
          },
          "provider": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Provider"
          },
          "model": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Model"
          },
          "configuration_fingerprint": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Fingerprint"
          },
          "generated_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Generated At"
          },
          "configuration_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Id"
          },
          "configuration_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Configuration Name"
          },
          "processing": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "queued",
                  "running",
                  "failed"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Processing"
          },
          "failure": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Failure"
          },
          "protection_locked": {
            "type": "boolean",
            "title": "Protection Locked",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "field_type",
          "owner_id",
          "locale",
          "label",
          "long",
          "source",
          "target",
          "source_fingerprint",
          "source_revision",
          "target_revision",
          "source_changed_at",
          "target_changed_at",
          "availability",
          "freshness",
          "protected",
          "approved",
          "retranslation_requested",
          "source_review_required",
          "provider",
          "model",
          "configuration_fingerprint",
          "generated_at"
        ],
        "title": "FieldTranslationRead"
      },
      "FieldTranslationWrite": {
        "properties": {
          "action": {
            "type": "string",
            "enum": [
              "save",
              "approve",
              "revoke_approval",
              "protect",
              "remove_protection",
              "promote",
              "request_retranslation",
              "cancel_retranslation"
            ],
            "title": "Action"
          },
          "source_fingerprint": {
            "type": "string",
            "title": "Source Fingerprint"
          },
          "source_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Revision"
          },
          "target_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Revision"
          },
          "text": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Text"
          },
          "confirm_protected_removal": {
            "type": "boolean",
            "title": "Confirm Protected Removal",
            "default": false
          },
          "article_source": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "en",
                  "cs",
                  "unknown"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "action",
          "source_fingerprint",
          "source_revision",
          "target_revision"
        ],
        "title": "FieldTranslationWrite"
      },
      "FieldWorkspace": {
        "properties": {
          "polling": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PollDiagnostics"
              },
              {
                "type": "null"
              }
            ]
          },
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
          },
          "can_start_live": {
            "type": "boolean",
            "title": "Can Start Live",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "polling",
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
      "GlossaryTerm": {
        "properties": {
          "source_term": {
            "type": "string",
            "maxLength": 300,
            "minLength": 1,
            "title": "Source Term"
          },
          "target_term": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Term"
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
          "do_not_translate": {
            "type": "boolean",
            "title": "Do Not Translate",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "source_term"
        ],
        "title": "GlossaryTerm"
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
      "HikeAnnouncementRead": {
        "properties": {
          "title": {
            "type": "string",
            "title": "Title"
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
          "private_cover": {
            "type": "boolean",
            "title": "Private Cover"
          }
        },
        "type": "object",
        "required": [
          "title",
          "geographic_label",
          "cover_sources",
          "private_cover"
        ],
        "title": "HikeAnnouncementRead"
      },
      "HikeAutomationEdits": {
        "properties": {
          "expected": {
            "type": "string",
            "title": "Expected"
          },
          "choices": {
            "additionalProperties": {
              "$ref": "#/components/schemas/WandChange"
            },
            "type": "object",
            "maxProperties": 11,
            "minProperties": 1,
            "title": "Choices"
          }
        },
        "type": "object",
        "required": [
          "expected",
          "choices"
        ],
        "title": "HikeAutomationEdits"
      },
      "HikeAutomationPreview": {
        "properties": {
          "automation": {
            "additionalProperties": {
              "additionalProperties": true,
              "type": "object"
            },
            "type": "object",
            "title": "Automation"
          },
          "values": {
            "additionalProperties": true,
            "type": "object",
            "title": "Values"
          }
        },
        "type": "object",
        "required": [
          "automation",
          "values"
        ],
        "title": "HikeAutomationPreview"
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
          },
          "thumbnail": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Thumbnail"
          },
          "responsive": {
            "additionalProperties": {
              "type": "string"
            },
            "type": "object",
            "title": "Responsive"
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
      "HikeCreation": {
        "properties": {
          "request_id": {
            "type": "string",
            "format": "uuid",
            "title": "Request Id"
          },
          "location_id": {
            "type": "string",
            "format": "uuid",
            "title": "Location Id"
          },
          "status": {
            "type": "string",
            "enum": [
              "planned",
              "completed",
              "aborted"
            ],
            "title": "Status",
            "default": "planned"
          },
          "template": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TemplateSelection"
              },
              {
                "type": "null"
              }
            ]
          },
          "recorded": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "mapshare": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "request_id",
          "location_id"
        ],
        "title": "HikeCreation"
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
            "title": "Geographic Label",
            "x-managed-translation": {
              "field_type": "hike_geographic_label.geographic_label",
              "long": false,
              "max_length": 160
            }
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
          "hiking_locality": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hiking Locality"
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
          }
        },
        "type": "object",
        "required": [
          "locale",
          "title",
          "tagline",
          "summary_markdown",
          "description_markdown",
          "slug"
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
      "HikePageContentRead": {
        "properties": {
          "gallery": {
            "$ref": "#/components/schemas/PhotoGalleryPage"
          },
          "neighbors": {
            "$ref": "#/components/schemas/HikeNeighborsRead"
          }
        },
        "type": "object",
        "required": [
          "gallery",
          "neighbors"
        ],
        "title": "HikePageContentRead"
      },
      "HikeRead": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
          },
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
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Stage",
            "description": "Stable ID of a stopping stage in the selected itinerary."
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
                "type": "string",
                "format": "uuid"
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
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Stage"
          },
          "route_direction": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteDirection"
              },
              {
                "type": "null"
              }
            ]
          },
          "category": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "long_distance",
                  "multi_day",
                  "day"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Category"
          },
          "page_content": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikePageContentRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "awaiting_departure": {
            "type": "boolean",
            "title": "Awaiting Departure",
            "default": false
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
          "dataset_outcomes": {
            "anyOf": [
              {
                "additionalProperties": {
                  "$ref": "#/components/schemas/DatasetOutcome"
                },
                "type": "object"
              },
              {
                "type": "null"
              }
            ],
            "title": "Dataset Outcomes"
          },
          "initial_status": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeStatus"
              },
              {
                "type": "null"
              }
            ]
          },
          "provisional": {
            "type": "boolean",
            "title": "Provisional",
            "default": false
          },
          "tracking_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking Start At"
          },
          "tracking_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking End At"
          },
          "duration_minutes": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duration Minutes"
          },
          "publication_blockers": {
            "items": {
              "additionalProperties": true,
              "type": "object"
            },
            "type": "array",
            "title": "Publication Blockers"
          },
          "automation": {
            "additionalProperties": {
              "additionalProperties": true,
              "type": "object"
            },
            "type": "object",
            "title": "Automation"
          },
          "automation_conflicts": {
            "items": {
              "additionalProperties": true,
              "type": "object"
            },
            "type": "array",
            "title": "Automation Conflicts"
          },
          "first_stage_number": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "First Stage Number"
          },
          "last_stage_number": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Stage Number"
          },
          "translation_blockers": {
            "items": {
              "$ref": "#/components/schemas/TranslationBlocker"
            },
            "type": "array",
            "title": "Translation Blockers"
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
          "overnights_applicable": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Overnights Applicable"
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
          "tags": {
            "items": {
              "$ref": "#/components/schemas/PublishedTag"
            },
            "type": "array",
            "title": "Tags"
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
          "source_title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Title"
          },
          "article_source_locale": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source Locale"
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
          "location_is_mountain": {
            "type": "boolean",
            "title": "Location Is Mountain",
            "default": false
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
          "cover_photo_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Cover Photo Id"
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
      "HikeSectionPatch": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
          },
          "changes": {
            "items": {
              "$ref": "#/components/schemas/FieldChange"
            },
            "type": "array",
            "maxItems": 512,
            "title": "Changes"
          },
          "context": {
            "additionalProperties": {
              "$ref": "#/components/schemas/JsonValue"
            },
            "type": "object",
            "title": "Context"
          },
          "protected_translation_removals": {
            "additionalProperties": {
              "additionalProperties": {
                "type": "string",
                "format": "uuid"
              },
              "type": "object"
            },
            "type": "object",
            "title": "Protected Translation Removals"
          },
          "confirm_route_replacement": {
            "type": "boolean",
            "title": "Confirm Route Replacement",
            "default": false
          },
          "confirm_calendar_reset": {
            "type": "boolean",
            "title": "Confirm Calendar Reset",
            "default": false
          },
          "datasets": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/DatasetEdits"
              },
              {
                "type": "null"
              }
            ]
          },
          "automation": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeAutomationEdits"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "HikeSectionPatch"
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
      "HikeSourceContent": {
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
            "title": "Geographic Label",
            "x-managed-translation": {
              "field_type": "hike_geographic_label.geographic_label",
              "long": false,
              "max_length": 160
            }
          },
          "title": {
            "type": "string",
            "maxLength": 240,
            "minLength": 1,
            "title": "Title",
            "x-managed-translation": {
              "field_type": "hike.title",
              "long": false,
              "max_length": 240
            }
          },
          "hiking_locality": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ],
            "title": "Hiking Locality",
            "x-managed-translation": {
              "field_type": "hike.hiking_locality",
              "long": false,
              "max_length": 160
            }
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
            "title": "Tagline",
            "x-managed-translation": {
              "field_type": "hike.tagline",
              "long": false,
              "max_length": 500
            }
          },
          "summary_markdown": {
            "type": "string",
            "title": "Summary Markdown",
            "default": "",
            "x-managed-translation": {
              "field_type": "hike.summary_markdown",
              "long": true
            }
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
            "title": "Description Markdown",
            "x-managed-translation": {
              "field_type": "hike.description_markdown",
              "long": true
            }
          }
        },
        "type": "object",
        "required": [
          "title"
        ],
        "title": "HikeSourceContent"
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
          "duration_minutes": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duration Minutes"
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
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stop Stage",
            "description": "Stable ID of a stopping stage in the selected itinerary."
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
                "type": "string",
                "format": "uuid"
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
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Stage"
          },
          "route_direction": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteDirection"
              },
              {
                "type": "null"
              }
            ]
          },
          "time_zone": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 64,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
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
          "tag_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Tag Ids"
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
          "tracking_start_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking Start At"
          },
          "tracking_end_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Tracking End At"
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
          "source": {
            "$ref": "#/components/schemas/HikeSourceContent"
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
          "source"
        ],
        "title": "HikeWrite"
      },
      "ImportedHike": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Template Id"
          },
          "points": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Points"
          },
          "duplicates": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Duplicates"
          },
          "excluded": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Excluded"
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
      "IssuedCredential": {
        "properties": {
          "credential": {
            "$ref": "#/components/schemas/CredentialRead"
          },
          "token": {
            "type": "string",
            "title": "Token"
          }
        },
        "type": "object",
        "required": [
          "credential",
          "token"
        ],
        "title": "IssuedCredential"
      },
      "JobRead": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "field_type": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Field Type"
          },
          "field_label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Field Label"
          },
          "entity_id": {
            "type": "string",
            "format": "uuid",
            "title": "Entity Id"
          },
          "entity_type": {
            "type": "string",
            "title": "Entity Type"
          },
          "owner": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TranslationOwnerRead"
              },
              {
                "type": "null"
              }
            ]
          },
          "submission_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Submission Id"
          },
          "current_submission": {
            "type": "boolean",
            "title": "Current Submission",
            "default": false
          },
          "target_locale": {
            "type": "string",
            "title": "Target Locale"
          },
          "model": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Model"
          },
          "status": {
            "type": "string",
            "title": "Status"
          },
          "attempts": {
            "type": "integer",
            "title": "Attempts"
          },
          "available_at": {
            "type": "string",
            "format": "date-time",
            "title": "Available At"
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
          },
          "source_locale": {
            "type": "string",
            "title": "Source Locale"
          },
          "failure_code": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Failure Code"
          },
          "dispatched_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Dispatched At"
          },
          "provider_outcome": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Provider Outcome"
          },
          "last_error": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last Error"
          },
          "retry_model": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Retry Model"
          }
        },
        "type": "object",
        "required": [
          "id",
          "field_type",
          "entity_id",
          "entity_type",
          "submission_id",
          "target_locale",
          "model",
          "status",
          "attempts",
          "available_at",
          "created_at",
          "updated_at",
          "source_locale",
          "failure_code",
          "dispatched_at",
          "provider_outcome",
          "last_error"
        ],
        "title": "JobRead"
      },
      "JsonValue": {},
      "LanguageConfiguration": {
        "properties": {
          "instructions": {
            "type": "string",
            "title": "Instructions"
          },
          "glossary": {
            "items": {
              "$ref": "#/components/schemas/GlossaryTerm"
            },
            "type": "array",
            "title": "Glossary"
          }
        },
        "type": "object",
        "required": [
          "instructions",
          "glossary"
        ],
        "title": "LanguageConfiguration"
      },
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
      "LocaleTranslationWrite": {
        "properties": {
          "action": {
            "type": "string",
            "enum": [
              "save",
              "approve",
              "revoke_approval",
              "protect",
              "remove_protection",
              "promote",
              "request_retranslation",
              "cancel_retranslation"
            ],
            "title": "Action"
          },
          "source_fingerprint": {
            "type": "string",
            "title": "Source Fingerprint"
          },
          "source_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Revision"
          },
          "target_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Revision"
          },
          "text": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Text"
          },
          "confirm_protected_removal": {
            "type": "boolean",
            "title": "Confirm Protected Removal",
            "default": false
          },
          "article_source": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "en",
                  "cs",
                  "unknown"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source"
          },
          "locale": {
            "type": "string",
            "enum": [
              "en",
              "sv"
            ],
            "title": "Locale"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "action",
          "source_fingerprint",
          "source_revision",
          "target_revision",
          "locale"
        ],
        "title": "LocaleTranslationWrite"
      },
      "LocationAvailability": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "public_locales": {
            "items": {
              "type": "string",
              "enum": [
                "cs",
                "en",
                "sv"
              ]
            },
            "type": "array",
            "title": "Public Locales"
          },
          "preview_locales": {
            "items": {
              "type": "string",
              "enum": [
                "cs",
                "en",
                "sv"
              ]
            },
            "type": "array",
            "title": "Preview Locales"
          }
        },
        "type": "object",
        "required": [
          "id",
          "published",
          "public_locales",
          "preview_locales"
        ],
        "title": "LocationAvailability"
      },
      "LocationCreate": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
          },
          "tag_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Tag Ids"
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
          "hiking_months": {
            "anyOf": [
              {
                "items": {
                  "type": "integer"
                },
                "type": "array",
                "minItems": 1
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
          },
          "kind": {
            "$ref": "#/components/schemas/LocationKind",
            "default": "trail"
          },
          "main_template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Main Template Id"
          },
          "source": {
            "$ref": "#/components/schemas/LocationSource"
          }
        },
        "type": "object",
        "required": [
          "country_codes",
          "source"
        ],
        "title": "LocationCreate"
      },
      "LocationDetailRead": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
          },
          "name": {
            "type": "string",
            "title": "Name",
            "x-managed-translation": {
              "field_type": "location.name",
              "long": false,
              "max_length": 200
            }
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
            "title": "Description Markdown",
            "x-managed-translation": {
              "field_type": "location.description_markdown",
              "long": true
            }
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
            "title": "Season Note",
            "x-managed-translation": {
              "field_type": "location.season_note",
              "long": true
            }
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
            "title": "Overnight Restrictions Note",
            "x-managed-translation": {
              "field_type": "location.overnight_restrictions_note",
              "long": true
            }
          },
          "tags": {
            "items": {
              "$ref": "#/components/schemas/PublishedTag"
            },
            "type": "array",
            "title": "Tags"
          },
          "main_template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Main Template Id"
          },
          "polygon_filename": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Polygon Filename"
          },
          "polygon_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Polygon Revision"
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
          },
          "publication_gaps": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Publication Gaps"
          }
        },
        "type": "object",
        "required": [
          "name",
          "id",
          "kind",
          "official_url",
          "logo_url",
          "information_checked_at",
          "country_codes",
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
        "title": "LocationDetailRead"
      },
      "LocationGallery": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/LocationPhotoRead"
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
          },
          "featured_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Featured Ids"
          },
          "cover_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Cover Id"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset",
          "featured_ids",
          "cover_id"
        ],
        "title": "LocationGallery"
      },
      "LocationKind": {
        "type": "string",
        "enum": [
          "trail",
          "area"
        ],
        "title": "LocationKind"
      },
      "LocationPhotoOrder": {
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
          },
          "expected_visible": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "maxItems": 10_000,
            "title": "Expected Visible"
          }
        },
        "type": "object",
        "required": [
          "ids",
          "expected_visible"
        ],
        "title": "LocationPhotoOrder"
      },
      "LocationPhotoRead": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "sort_order": {
            "type": "integer",
            "title": "Sort Order"
          },
          "featured": {
            "type": "boolean",
            "title": "Featured"
          },
          "visible": {
            "type": "boolean",
            "title": "Visible"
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
          "sources": {
            "items": {
              "$ref": "#/components/schemas/PhotoSource"
            },
            "type": "array",
            "title": "Sources"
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
              "type": "string"
            },
            "type": "object",
            "title": "Translation"
          },
          "source_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Id"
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
          "hike_title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Hike Title"
          },
          "candidate": {
            "type": "boolean",
            "title": "Candidate",
            "default": false
          },
          "available": {
            "type": "boolean",
            "title": "Available",
            "default": true
          },
          "pending_publication": {
            "type": "boolean",
            "title": "Pending Publication",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "id",
          "sort_order",
          "featured",
          "visible",
          "width",
          "height",
          "thumbnail_url",
          "image_url",
          "sources",
          "alt",
          "caption",
          "translation"
        ],
        "title": "LocationPhotoRead"
      },
      "LocationPublication": {
        "properties": {
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "revision": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Revision"
          },
          "hike_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Hike Ids"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "published"
        ],
        "title": "LocationPublication"
      },
      "LocationRead": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
          },
          "name": {
            "type": "string",
            "title": "Name",
            "x-managed-translation": {
              "field_type": "location.name",
              "long": false,
              "max_length": 200
            }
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
            "title": "Description Markdown",
            "x-managed-translation": {
              "field_type": "location.description_markdown",
              "long": true
            }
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
            "title": "Season Note",
            "x-managed-translation": {
              "field_type": "location.season_note",
              "long": true
            }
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
            "title": "Overnight Restrictions Note",
            "x-managed-translation": {
              "field_type": "location.overnight_restrictions_note",
              "long": true
            }
          },
          "tags": {
            "items": {
              "$ref": "#/components/schemas/PublishedTag"
            },
            "type": "array",
            "title": "Tags"
          },
          "main_template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Main Template Id"
          },
          "polygon_filename": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Polygon Filename"
          },
          "polygon_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Polygon Revision"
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
          "information_checked_at",
          "country_codes",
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
      "LocationSelection": {
        "properties": {
          "visibility": {
            "items": {
              "$ref": "#/components/schemas/VisibilityChange"
            },
            "type": "array",
            "maxItems": 10_000,
            "title": "Visibility"
          },
          "cover": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PhotoCoverWrite"
              },
              {
                "type": "null"
              }
            ]
          },
          "featured": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PhotoFeaturedWrite"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "title": "LocationSelection"
      },
      "LocationSource": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name",
            "x-managed-translation": {
              "field_type": "location.name",
              "long": false,
              "max_length": 200
            }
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
            "title": "Description Markdown",
            "x-managed-translation": {
              "field_type": "location.description_markdown",
              "long": true
            }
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
            "title": "Season Note",
            "x-managed-translation": {
              "field_type": "location.season_note",
              "long": true
            }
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
            "title": "Overnight Restrictions Note",
            "x-managed-translation": {
              "field_type": "location.overnight_restrictions_note",
              "long": true
            }
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "LocationSource"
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
          "tag_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Tag Ids"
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
          "hiking_months": {
            "anyOf": [
              {
                "items": {
                  "type": "integer"
                },
                "type": "array",
                "minItems": 1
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
          },
          "kind": {
            "$ref": "#/components/schemas/LocationKind",
            "default": "trail"
          },
          "main_template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Main Template Id"
          },
          "source": {
            "$ref": "#/components/schemas/LocationSource"
          }
        },
        "type": "object",
        "required": [
          "country_codes",
          "source"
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
      "MapShareConfigurationRead": {
        "properties": {
          "password": {
            "type": "string",
            "maxLength": 256,
            "title": "Password"
          },
          "tracking_interval_minutes": {
            "type": "integer",
            "maximum": 2_147_483_647,
            "exclusiveMinimum": 0,
            "title": "Tracking Interval Minutes",
            "default": 10
          },
          "configuration_revision": {
            "type": "string",
            "title": "Configuration Revision"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "password",
          "configuration_revision"
        ],
        "title": "MapShareConfigurationRead"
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
          "tracking_interval_minutes": {
            "type": "integer",
            "title": "Tracking Interval Minutes"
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
          "polling": {
            "$ref": "#/components/schemas/PollDiagnostics"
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
          "tracking_interval_minutes",
          "configuration_revision",
          "mapshare_url",
          "polling_interval_seconds",
          "discovery",
          "ongoing_hike",
          "polling_expected",
          "polling",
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
          "tracking_interval_minutes": {
            "type": "integer",
            "maximum": 2_147_483_647,
            "exclusiveMinimum": 0,
            "title": "Tracking Interval Minutes",
            "default": 10
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "password"
        ],
        "title": "MapShareSettings"
      },
      "MembershipAvailability": {
        "properties": {
          "tag_id": {
            "type": "string",
            "format": "uuid",
            "title": "Tag Id"
          },
          "reason": {
            "type": "string",
            "enum": [
              "scope",
              "conflict"
            ],
            "title": "Reason"
          },
          "conflicting_tag": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Conflicting Tag"
          },
          "affected": {
            "items": {
              "$ref": "#/components/schemas/TagUsage"
            },
            "type": "array",
            "title": "Affected"
          }
        },
        "type": "object",
        "required": [
          "tag_id",
          "reason"
        ],
        "title": "MembershipAvailability"
      },
      "MembershipPreview": {
        "properties": {
          "members": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Members"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "candidates": {
            "anyOf": [
              {
                "items": {
                  "type": "string",
                  "format": "uuid"
                },
                "type": "array",
                "maxItems": 100
              },
              {
                "type": "null"
              }
            ],
            "title": "Candidates"
          }
        },
        "type": "object",
        "required": [
          "members"
        ],
        "title": "MembershipPreview"
      },
      "ModelCatalog": {
        "properties": {
          "models": {
            "items": {
              "$ref": "#/components/schemas/ConfiguredModel"
            },
            "type": "array",
            "title": "Models"
          },
          "error": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "missing_key",
                  "authentication",
                  "provider"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Error"
          }
        },
        "type": "object",
        "required": [
          "models",
          "error"
        ],
        "title": "ModelCatalog"
      },
      "ModelCount": {
        "properties": {
          "model": {
            "type": "string",
            "title": "Model"
          },
          "count": {
            "type": "integer",
            "title": "Count"
          }
        },
        "type": "object",
        "required": [
          "model",
          "count"
        ],
        "title": "ModelCount"
      },
      "ModelProgress": {
        "properties": {
          "model": {
            "type": "string",
            "title": "Model"
          },
          "submission_id": {
            "type": "string",
            "format": "uuid",
            "title": "Submission Id"
          },
          "submitted_at": {
            "type": "string",
            "format": "date-time",
            "title": "Submitted At"
          },
          "counts": {
            "additionalProperties": {
              "type": "integer"
            },
            "type": "object",
            "title": "Counts"
          }
        },
        "type": "object",
        "required": [
          "model",
          "submission_id",
          "submitted_at",
          "counts"
        ],
        "title": "ModelProgress"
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
      "NormalizeTranslation": {
        "properties": {
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "value": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Value"
          },
          "saved": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Saved"
          },
          "owner_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Owner Id"
          },
          "locale": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "en",
                  "sv"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Locale"
          }
        },
        "type": "object",
        "required": [
          "field_type",
          "value"
        ],
        "title": "NormalizeTranslation"
      },
      "NormalizedTranslation": {
        "properties": {
          "value": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Value"
          },
          "empty": {
            "type": "boolean",
            "title": "Empty"
          },
          "changed": {
            "type": "boolean",
            "title": "Changed"
          },
          "action": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "save",
                  "approve",
                  "revoke_approval",
                  "protect",
                  "remove_protection",
                  "promote",
                  "request_retranslation",
                  "cancel_retranslation"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Action"
          }
        },
        "type": "object",
        "required": [
          "value",
          "empty",
          "changed"
        ],
        "title": "NormalizedTranslation"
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
          },
          "awaiting_departure": {
            "type": "boolean",
            "title": "Awaiting Departure",
            "default": false
          },
          "announcement": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/HikeAnnouncementRead"
              },
              {
                "type": "null"
              }
            ]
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
      "OvernightAutomationEdit": {
        "properties": {
          "expected_revision": {
            "type": "string",
            "title": "Expected Revision"
          },
          "expected_stays": {
            "items": {
              "$ref": "#/components/schemas/OvernightStayRead"
            },
            "type": "array",
            "title": "Expected Stays"
          },
          "enabled": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Enabled"
          },
          "register_choice": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/WandChange"
              },
              {
                "type": "null"
              }
            ]
          },
          "stay_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Stay Id"
          },
          "choices": {
            "additionalProperties": {
              "$ref": "#/components/schemas/WandChange"
            },
            "type": "object",
            "maxProperties": 5,
            "title": "Choices"
          },
          "fields": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/SectionPatch"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "expected_revision",
          "expected_stays"
        ],
        "title": "OvernightAutomationEdit"
      },
      "OvernightAutomationRead": {
        "properties": {
          "stays": {
            "items": {
              "$ref": "#/components/schemas/OvernightStayRead"
            },
            "type": "array",
            "title": "Stays"
          },
          "overnight_register": {
            "anyOf": [
              {
                "additionalProperties": true,
                "type": "object"
              },
              {
                "type": "null"
              }
            ],
            "title": "Overnight Register"
          }
        },
        "type": "object",
        "required": [
          "stays",
          "overnight_register"
        ],
        "title": "OvernightAutomationRead"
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
          "automation": {
            "additionalProperties": {
              "additionalProperties": true,
              "type": "object"
            },
            "type": "object",
            "title": "Automation"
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
      "Page_CollectionStage_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/CollectionStage"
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
        "title": "Page[CollectionStage]"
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
      "Page_JobRead_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/JobRead"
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
        "title": "Page[JobRead]"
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
      "Page_ModelProgress_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/ModelProgress"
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
        "title": "Page[ModelProgress]"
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
      "Page_RegistryListingRow_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/RegistryListingRow"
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
        "title": "Page[RegistryListingRow]"
      },
      "Page_TagOption_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/TagOption"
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
        "title": "Page[TagOption]"
      },
      "Page_TagUsage_": {
        "properties": {
          "items": {
            "items": {
              "$ref": "#/components/schemas/TagUsage"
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
        "title": "Page[TagUsage]"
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
      "Permission": {
        "type": "string",
        "enum": [
          "read_hikes",
          "write_draft_hikes",
          "write_published_hikes",
          "read_locations",
          "write_draft_locations",
          "write_published_locations"
        ],
        "title": "Permission"
      },
      "PhotoCoverRead": {
        "properties": {
          "photo_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Photo Id"
          }
        },
        "type": "object",
        "required": [
          "photo_id"
        ],
        "title": "PhotoCoverRead"
      },
      "PhotoCoverWrite": {
        "properties": {
          "photo_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Photo Id"
          },
          "expected": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "photo_id",
          "expected"
        ],
        "title": "PhotoCoverWrite"
      },
      "PhotoEditorialSource": {
        "properties": {
          "alt": {
            "type": "string",
            "maxLength": 1000,
            "title": "Alt",
            "default": "",
            "x-managed-translation": {
              "field_type": "photo.alt",
              "long": false,
              "max_length": 1000
            }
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
            "title": "Caption",
            "x-managed-translation": {
              "field_type": "photo.caption",
              "long": false,
              "max_length": 5000
            }
          }
        },
        "additionalProperties": false,
        "type": "object",
        "title": "PhotoEditorialSource"
      },
      "PhotoFeaturedRead": {
        "properties": {
          "ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "maxItems": 3,
            "title": "Ids"
          }
        },
        "type": "object",
        "required": [
          "ids"
        ],
        "title": "PhotoFeaturedRead"
      },
      "PhotoFeaturedWrite": {
        "properties": {
          "ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "maxItems": 3,
            "title": "Ids"
          },
          "expected": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "maxItems": 3,
            "title": "Expected"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "ids",
          "expected"
        ],
        "title": "PhotoFeaturedWrite"
      },
      "PhotoGalleryPage": {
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
          },
          "featured_ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Featured Ids"
          }
        },
        "type": "object",
        "required": [
          "items",
          "total",
          "limit",
          "offset"
        ],
        "title": "PhotoGalleryPage"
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
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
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
          "sort_order": {
            "type": "integer",
            "title": "Sort Order"
          },
          "featured": {
            "type": "boolean",
            "title": "Featured",
            "default": false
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
          "sources": {
            "items": {
              "$ref": "#/components/schemas/PhotoSource"
            },
            "type": "array",
            "title": "Sources"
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
      "PhotoSource": {
        "properties": {
          "url": {
            "type": "string",
            "title": "Url"
          },
          "width": {
            "type": "integer",
            "title": "Width"
          }
        },
        "type": "object",
        "required": [
          "url",
          "width"
        ],
        "title": "PhotoSource"
      },
      "PhotoWrite": {
        "properties": {
          "source": {
            "$ref": "#/components/schemas/PhotoEditorialSource"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "source"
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
      "PollDiagnostics": {
        "properties": {
          "as_of": {
            "type": "string",
            "format": "date-time",
            "title": "As Of"
          },
          "mode": {
            "type": "string",
            "enum": [
              "idle",
              "armed",
              "ongoing",
              "replay"
            ],
            "title": "Mode"
          },
          "health": {
            "$ref": "#/components/schemas/PollingHealth"
          },
          "outcome": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/PollOutcome"
              },
              {
                "type": "null"
              }
            ]
          },
          "attempt_age_seconds": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Attempt Age Seconds"
          },
          "success_age_seconds": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Success Age Seconds"
          },
          "interval_seconds": {
            "type": "integer",
            "title": "Interval Seconds"
          },
          "next_attempt_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Next Attempt At"
          },
          "covered_until": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Covered Until"
          }
        },
        "type": "object",
        "required": [
          "as_of",
          "mode",
          "health",
          "outcome",
          "attempt_age_seconds",
          "success_age_seconds",
          "interval_seconds",
          "next_attempt_at",
          "covered_until"
        ],
        "title": "PollDiagnostics"
      },
      "PollOutcome": {
        "type": "string",
        "enum": [
          "received",
          "empty",
          "authentication_failed",
          "feed_failed",
          "backoff",
          "internal_failed"
        ]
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
      "PreparationInput": {
        "properties": {
          "file": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "recording": {
            "type": "boolean",
            "title": "Recording",
            "default": false
          }
        },
        "type": "object",
        "title": "PreparationInput"
      },
      "PreparationPreview": {
        "properties": {
          "name": {
            "type": "string",
            "title": "Name"
          },
          "filename": {
            "type": "string",
            "title": "Filename"
          },
          "total": {
            "type": "integer",
            "title": "Total"
          },
          "preserve": {
            "items": {
              "$ref": "#/components/schemas/PreparationStage"
            },
            "type": "array",
            "title": "Preserve"
          },
          "reverse": {
            "items": {
              "$ref": "#/components/schemas/PreparationStage"
            },
            "type": "array",
            "title": "Reverse"
          },
          "overlapping_recordings": {
            "type": "boolean",
            "title": "Overlapping Recordings",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "name",
          "filename",
          "total",
          "preserve",
          "reverse"
        ],
        "title": "PreparationPreview"
      },
      "PreparationStage": {
        "properties": {
          "position": {
            "type": "integer",
            "title": "Position"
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
          "label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Label"
          }
        },
        "type": "object",
        "required": [
          "position",
          "start",
          "end",
          "label"
        ],
        "title": "PreparationStage"
      },
      "Preview": {
        "properties": {
          "point_count": {
            "type": "integer",
            "title": "Point Count"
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
          "parts": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Parts",
            "default": []
          },
          "first": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "First"
          },
          "last": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ],
            "title": "Last"
          },
          "overlapping_recordings": {
            "type": "boolean",
            "title": "Overlapping Recordings",
            "default": false
          }
        },
        "type": "object",
        "required": [
          "point_count"
        ],
        "title": "Preview"
      },
      "ProcessingRead": {
        "properties": {
          "models": {
            "items": {
              "$ref": "#/components/schemas/ModelProgress"
            },
            "type": "array",
            "title": "Models"
          },
          "jobs": {
            "$ref": "#/components/schemas/Page_JobRead_"
          }
        },
        "type": "object",
        "required": [
          "models",
          "jobs"
        ],
        "title": "ProcessingRead"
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
      "PublicationHike": {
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
        "title": "PublicationHike"
      },
      "PublicationOptions": {
        "properties": {
          "published": {
            "type": "boolean",
            "title": "Published"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "revision": {
            "type": "string",
            "title": "Revision"
          },
          "hikes": {
            "items": {
              "$ref": "#/components/schemas/PublicationHike"
            },
            "type": "array",
            "title": "Hikes"
          }
        },
        "type": "object",
        "required": [
          "published",
          "name",
          "revision",
          "hikes"
        ],
        "title": "PublicationOptions"
      },
      "PublishedTag": {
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
          "icon": {
            "type": "string",
            "title": "Icon"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "icon"
        ],
        "title": "PublishedTag"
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
      "Recommendations": {
        "properties": {
          "season": {
            "type": "string",
            "enum": [
              "winter",
              "spring",
              "summer",
              "autumn"
            ],
            "title": "Season"
          },
          "locations": {
            "items": {
              "$ref": "#/components/schemas/Destination"
            },
            "type": "array",
            "title": "Locations"
          }
        },
        "type": "object",
        "required": [
          "season",
          "locations"
        ],
        "title": "Recommendations"
      },
      "RegistryItem": {
        "properties": {
          "kind": {
            "type": "string",
            "enum": [
              "tag",
              "group"
            ],
            "title": "Kind"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          }
        },
        "type": "object",
        "required": [
          "kind",
          "id"
        ],
        "title": "RegistryItem"
      },
      "RegistryListingRow": {
        "properties": {
          "kind": {
            "type": "string",
            "enum": [
              "tag",
              "group"
            ],
            "title": "Kind"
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
          "icon": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Icon"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "member_count": {
            "type": "integer",
            "title": "Member Count"
          },
          "matching_member": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Matching Member"
          }
        },
        "type": "object",
        "required": [
          "kind",
          "id",
          "name",
          "icon",
          "applies_to",
          "member_count",
          "matching_member"
        ],
        "title": "RegistryListingRow"
      },
      "RegistryMembership": {
        "properties": {
          "group_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Id"
          }
        },
        "type": "object",
        "required": [
          "group_id"
        ],
        "title": "RegistryMembership"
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
      "RestrictionType": {
        "type": "string",
        "enum": [
          "camping_restricted",
          "advance_booking_required",
          "fees_apply"
        ],
        "title": "RestrictionType"
      },
      "RetryRequest": {
        "properties": {
          "model": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "title": "Model"
          },
          "confirm_paid": {
            "type": "boolean",
            "title": "Confirm Paid",
            "enum": [
              true
            ]
          },
          "confirm_additional_charge": {
            "type": "boolean",
            "title": "Confirm Additional Charge",
            "enum": [
              true
            ]
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "model",
          "confirm_paid",
          "confirm_additional_charge"
        ],
        "title": "RetryRequest"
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
      "RouteDirection": {
        "type": "string",
        "enum": [
          "forward",
          "backward"
        ],
        "title": "RouteDirection"
      },
      "RouteFile": {
        "properties": {
          "filename": {
            "type": "string",
            "maxLength": 255,
            "minLength": 1,
            "title": "Filename"
          },
          "content": {
            "type": "string",
            "maxLength": 47_000_000,
            "minLength": 1,
            "title": "Content"
          },
          "metadata": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 1_000_000
              },
              {
                "type": "null"
              }
            ],
            "title": "Metadata"
          }
        },
        "type": "object",
        "required": [
          "filename",
          "content"
        ],
        "title": "RouteFile"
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
      "SearchHit": {
        "properties": {
          "entity": {
            "type": "string",
            "enum": [
              "hike",
              "trail",
              "hikingArea",
              "tag",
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
          "matched_text": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Matched Text"
          },
          "matched_locale": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Matched Locale"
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
          },
          "tag_usage": {
            "items": {
              "$ref": "#/components/schemas/TagUsageSummary"
            },
            "type": "array",
            "title": "Tag Usage"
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
              "tag",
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
          "matched_text": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Matched Text"
          },
          "matched_locale": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Matched Locale"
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
          },
          "protected_translation_removals": {
            "additionalProperties": {
              "additionalProperties": {
                "type": "string",
                "format": "uuid"
              },
              "type": "object"
            },
            "type": "object",
            "title": "Protected Translation Removals"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "SectionPatch"
      },
      "SectionTranslationChange": {
        "properties": {
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "locale": {
            "type": "string",
            "enum": [
              "en",
              "sv"
            ],
            "title": "Locale"
          },
          "source_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Revision"
          },
          "source_fingerprint": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Fingerprint"
          },
          "target_revision": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Target Revision"
          },
          "text": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Text"
          },
          "confirm_protected_removal": {
            "type": "boolean",
            "title": "Confirm Protected Removal",
            "default": false
          },
          "article_source": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "en",
                  "cs",
                  "unknown"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Article Source"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "field_type",
          "locale",
          "source_revision",
          "source_fingerprint",
          "target_revision",
          "text"
        ],
        "title": "SectionTranslationChange"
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
      "StageBulkWandChange": {
        "properties": {
          "enabled": {
            "type": "boolean",
            "title": "Enabled"
          },
          "expected": {
            "anyOf": [
              {
                "additionalProperties": {
                  "$ref": "#/components/schemas/StageOverride"
                },
                "propertyNames": {
                  "format": "uuid"
                },
                "type": "object"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "enabled"
        ],
        "title": "StageBulkWandChange"
      },
      "StageOrder": {
        "properties": {
          "before": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Before"
          },
          "order": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Order"
          }
        },
        "type": "object",
        "required": [
          "before",
          "order"
        ],
        "title": "StageOrder"
      },
      "StageOverride": {
        "properties": {
          "status": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "pending",
                  "completed"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Status"
          },
          "completion_documented": {
            "type": "boolean",
            "title": "Completion Documented",
            "default": false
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
              "completed"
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
          "label": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Label"
          },
          "route_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Route Name"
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
      "StageStatus": {
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "pending",
              "completed"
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
      "StageWand": {
        "properties": {
          "fields": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Fields"
          },
          "potential_sources": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Potential Sources"
          },
          "enabled": {
            "type": "boolean",
            "title": "Enabled"
          },
          "source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source"
          },
          "alternatives": {
            "additionalProperties": {
              "items": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "type": "array"
            },
            "type": "object",
            "title": "Alternatives"
          }
        },
        "type": "object",
        "required": [
          "fields",
          "potential_sources",
          "enabled",
          "source",
          "alternatives"
        ],
        "title": "StageWand"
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
      "Submission": {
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
        "title": "Submission"
      },
      "TagDefinition": {
        "properties": {
          "section_translations": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/FieldTranslationRead"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Section Translations"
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
          "icon": {
            "type": "string",
            "title": "Icon"
          },
          "group_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Id"
          },
          "group_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          },
          "usage_count": {
            "type": "integer",
            "title": "Usage Count"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "icon",
          "group_id",
          "group_name",
          "applies_to",
          "position",
          "usage_count"
        ],
        "title": "TagDefinition"
      },
      "TagDeletionAssignment": {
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
          "entity": {
            "$ref": "#/components/schemas/TagEntity"
          },
          "tag_id": {
            "type": "string",
            "format": "uuid",
            "title": "Tag Id"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "entity",
          "tag_id"
        ],
        "title": "TagDeletionAssignment"
      },
      "TagDeletionConfirmation": {
        "properties": {
          "signature": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$",
            "title": "Signature"
          }
        },
        "type": "object",
        "required": [
          "signature"
        ],
        "title": "TagDeletionConfirmation"
      },
      "TagDeletionPreview": {
        "properties": {
          "signature": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$",
            "title": "Signature"
          },
          "name": {
            "type": "string",
            "title": "Name"
          },
          "group": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TagGroupWrite"
              },
              {
                "type": "null"
              }
            ]
          },
          "members": {
            "items": {
              "$ref": "#/components/schemas/PublishedTag"
            },
            "type": "array",
            "title": "Members"
          },
          "assignments": {
            "items": {
              "$ref": "#/components/schemas/TagDeletionAssignment"
            },
            "type": "array",
            "title": "Assignments"
          }
        },
        "type": "object",
        "required": [
          "signature",
          "name",
          "assignments"
        ],
        "title": "TagDeletionPreview"
      },
      "TagEntity": {
        "type": "string",
        "enum": [
          "hike",
          "trail",
          "hiking_area"
        ],
        "title": "TagEntity"
      },
      "TagGroupDefinition": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          },
          "members": {
            "items": {
              "$ref": "#/components/schemas/TagDefinition"
            },
            "type": "array",
            "title": "Members"
          }
        },
        "type": "object",
        "required": [
          "name",
          "id",
          "position",
          "members"
        ],
        "title": "TagGroupDefinition"
      },
      "TagGroupEdit": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "members": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagMemberWrite"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Members"
          },
          "expected_members": {
            "anyOf": [
              {
                "items": {
                  "type": "string",
                  "format": "uuid"
                },
                "type": "array"
              },
              {
                "type": "null"
              }
            ],
            "title": "Expected Members"
          },
          "before": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TagGroupWrite"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "TagGroupEdit"
      },
      "TagGroupSummary": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          }
        },
        "type": "object",
        "required": [
          "name",
          "id",
          "position"
        ],
        "title": "TagGroupSummary"
      },
      "TagGroupWrite": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "TagGroupWrite"
      },
      "TagLookup": {
        "properties": {
          "ids": {
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "type": "array",
            "title": "Ids"
          }
        },
        "type": "object",
        "required": [
          "ids"
        ],
        "title": "TagLookup"
      },
      "TagMemberWrite": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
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
          "source": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/TagSource"
              },
              {
                "type": "null"
              }
            ]
          },
          "icon": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 80,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Icon"
          },
          "similarity_acknowledgment": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ],
            "title": "Similarity Acknowledgment"
          },
          "before_group": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RegistryMembership"
              },
              {
                "type": "null"
              }
            ]
          },
          "before_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Before Name"
          },
          "before_icon": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 80,
                "minLength": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Before Icon"
          }
        },
        "type": "object",
        "title": "TagMemberWrite"
      },
      "TagOption": {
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
          "icon": {
            "type": "string",
            "title": "Icon"
          },
          "group_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Id"
          },
          "group_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          },
          "usage_count": {
            "anyOf": [
              {
                "type": "integer"
              },
              {
                "type": "null"
              }
            ],
            "title": "Usage Count"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "icon",
          "group_id",
          "group_name",
          "applies_to",
          "position"
        ],
        "title": "TagOption"
      },
      "TagOrder": {
        "properties": {
          "before": {
            "items": {
              "$ref": "#/components/schemas/RegistryItem"
            },
            "type": "array",
            "title": "Before"
          },
          "order": {
            "items": {
              "$ref": "#/components/schemas/RegistryItem"
            },
            "type": "array",
            "title": "Order"
          }
        },
        "type": "object",
        "required": [
          "before",
          "order"
        ],
        "title": "TagOrder"
      },
      "TagRegistryRead": {
        "properties": {
          "order": {
            "items": {
              "$ref": "#/components/schemas/RegistryItem"
            },
            "type": "array",
            "title": "Order"
          },
          "tags": {
            "items": {
              "$ref": "#/components/schemas/TagSummary"
            },
            "type": "array",
            "title": "Tags"
          },
          "groups": {
            "items": {
              "$ref": "#/components/schemas/TagGroupSummary"
            },
            "type": "array",
            "title": "Groups"
          }
        },
        "type": "object",
        "required": [
          "order",
          "tags",
          "groups"
        ],
        "title": "TagRegistryRead"
      },
      "TagSource": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200,
            "minLength": 1,
            "title": "Name",
            "x-managed-translation": {
              "field_type": "tag.name",
              "long": false,
              "max_length": 200
            }
          }
        },
        "type": "object",
        "required": [
          "name"
        ],
        "title": "TagSource"
      },
      "TagSummary": {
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
          "icon": {
            "type": "string",
            "title": "Icon"
          },
          "group_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Id"
          },
          "group_name": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Name"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "position": {
            "type": "integer",
            "title": "Position"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "icon",
          "group_id",
          "group_name",
          "applies_to",
          "position"
        ],
        "title": "TagSummary"
      },
      "TagUsage": {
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
          "entity": {
            "$ref": "#/components/schemas/TagEntity"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "entity"
        ],
        "title": "TagUsage"
      },
      "TagUsageSummary": {
        "properties": {
          "entity": {
            "$ref": "#/components/schemas/TagEntity"
          },
          "count": {
            "type": "integer",
            "title": "Count"
          },
          "first": {
            "$ref": "#/components/schemas/TagUsage"
          }
        },
        "type": "object",
        "required": [
          "entity",
          "count",
          "first"
        ],
        "title": "TagUsageSummary"
      },
      "TagWrite": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
          },
          "source": {
            "$ref": "#/components/schemas/TagSource"
          },
          "icon": {
            "type": "string",
            "maxLength": 80,
            "minLength": 1,
            "title": "Icon"
          },
          "applies_to": {
            "anyOf": [
              {
                "items": {
                  "$ref": "#/components/schemas/TagEntity"
                },
                "type": "array",
                "minItems": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Applies To"
          },
          "group_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Group Id"
          },
          "similarity_acknowledgment": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ],
            "title": "Similarity Acknowledgment"
          }
        },
        "type": "object",
        "required": [
          "source",
          "icon"
        ],
        "title": "TagWrite"
      },
      "TemplateImport": {
        "properties": {
          "request_id": {
            "type": "string",
            "format": "uuid",
            "title": "Request Id"
          },
          "selection": {
            "$ref": "#/components/schemas/TemplateSelection"
          },
          "confirmed": {
            "type": "boolean",
            "title": "Confirmed",
            "default": false
          },
          "expected": {
            "type": "string",
            "title": "Expected"
          }
        },
        "type": "object",
        "required": [
          "request_id",
          "selection",
          "expected"
        ],
        "title": "TemplateImport"
      },
      "TemplateOwner": {
        "properties": {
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
          "location_id": {
            "type": "string",
            "format": "uuid",
            "title": "Location Id"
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
          }
        },
        "type": "object",
        "required": [
          "location_id"
        ],
        "title": "TemplateOwner"
      },
      "TemplatePatch": {
        "properties": {
          "changes": {
            "items": {
              "$ref": "#/components/schemas/FieldChange"
            },
            "type": "array",
            "maxItems": 4001,
            "minItems": 1,
            "title": "Changes"
          },
          "context": {
            "additionalProperties": {
              "$ref": "#/components/schemas/JsonValue"
            },
            "type": "object",
            "title": "Context"
          },
          "protected_translation_removals": {
            "additionalProperties": {
              "additionalProperties": {
                "type": "string",
                "format": "uuid"
              },
              "type": "object"
            },
            "type": "object",
            "title": "Protected Translation Removals"
          },
          "itinerary_version": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ],
            "title": "Itinerary Version"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "TemplatePatch"
      },
      "TemplatePublication": {
        "properties": {
          "published": {
            "type": "boolean",
            "title": "Published"
          }
        },
        "type": "object",
        "required": [
          "published"
        ],
        "title": "TemplatePublication"
      },
      "TemplateSelection": {
        "properties": {
          "mode": {
            "type": "string",
            "enum": [
              "existing",
              "custom",
              "recorded"
            ],
            "title": "Mode"
          },
          "template_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Template Id"
          },
          "planning": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteFile"
              },
              {
                "type": "null"
              }
            ]
          },
          "start_stage": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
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
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "End Stage"
          },
          "start_position": {
            "anyOf": [
              {
                "type": "integer",
                "minimum": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "Start Position"
          },
          "end_position": {
            "anyOf": [
              {
                "type": "integer",
                "minimum": 1
              },
              {
                "type": "null"
              }
            ],
            "title": "End Position"
          },
          "direction": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/RouteDirection"
              },
              {
                "type": "null"
              }
            ]
          },
          "orientation": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "preserve",
                  "reverse"
                ]
              },
              {
                "type": "null"
              }
            ],
            "title": "Orientation"
          },
          "template_name": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "title": "Template Name"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "mode"
        ],
        "title": "TemplateSelection"
      },
      "Terrain": {
        "type": "string",
        "enum": [
          "lowland",
          "mountain"
        ],
        "title": "Terrain"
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
          "published": {
            "type": "boolean",
            "title": "Published"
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
          "can_delete": {
            "type": "boolean",
            "title": "Can Delete"
          },
          "can_unpublish": {
            "type": "boolean",
            "title": "Can Unpublish"
          },
          "can_edit_structure": {
            "type": "boolean",
            "title": "Can Edit Structure"
          },
          "can_promote": {
            "type": "boolean",
            "title": "Can Promote"
          },
          "relations": {
            "items": {
              "$ref": "#/components/schemas/ListingRelation"
            },
            "type": "array",
            "title": "Relations"
          },
          "stages": {
            "items": {
              "$ref": "#/components/schemas/CollectionStage"
            },
            "type": "array",
            "title": "Stages"
          },
          "itinerary_version": {
            "type": "string",
            "title": "Itinerary Version"
          }
        },
        "type": "object",
        "required": [
          "id",
          "name",
          "published",
          "location_id",
          "hike_id",
          "can_delete",
          "can_unpublish",
          "can_edit_structure",
          "can_promote",
          "relations",
          "stages",
          "itinerary_version"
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
          "published": {
            "type": "boolean",
            "title": "Published"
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
          "published",
          "location_id",
          "hike_id"
        ],
        "title": "TrackCollectionRead"
      },
      "TrailGeometry": {
        "properties": {
          "type": {
            "type": "string",
            "title": "Type",
            "default": "MultiLineString",
            "enum": [
              "MultiLineString"
            ]
          },
          "coordinates": {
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
            "title": "Coordinates"
          }
        },
        "type": "object",
        "required": [
          "coordinates"
        ],
        "title": "TrailGeometry"
      },
      "TranslatedSectionPatch": {
        "properties": {
          "translation_changes": {
            "items": {
              "$ref": "#/components/schemas/SectionTranslationChange"
            },
            "type": "array",
            "maxItems": 64,
            "title": "Translation Changes"
          },
          "changes": {
            "items": {
              "$ref": "#/components/schemas/FieldChange"
            },
            "type": "array",
            "maxItems": 512,
            "title": "Changes"
          },
          "context": {
            "additionalProperties": {
              "$ref": "#/components/schemas/JsonValue"
            },
            "type": "object",
            "title": "Context"
          },
          "protected_translation_removals": {
            "additionalProperties": {
              "additionalProperties": {
                "type": "string",
                "format": "uuid"
              },
              "type": "object"
            },
            "type": "object",
            "title": "Protected Translation Removals"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "changes"
        ],
        "title": "TranslatedSectionPatch"
      },
      "TranslationBlocker": {
        "properties": {
          "owner": {
            "$ref": "#/components/schemas/TranslationOwnerRead"
          },
          "owner_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Owner Id"
          },
          "nested_title": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Nested Title"
          },
          "field_type": {
            "type": "string",
            "title": "Field Type"
          },
          "field_label": {
            "type": "string",
            "title": "Field Label"
          },
          "locale": {
            "type": "string",
            "enum": [
              "en",
              "sv",
              "cs"
            ],
            "title": "Locale"
          },
          "reason": {
            "type": "string",
            "enum": [
              "missing_text",
              "invalid_slug"
            ],
            "title": "Reason"
          }
        },
        "type": "object",
        "required": [
          "owner",
          "field_type",
          "field_label",
          "locale",
          "reason"
        ],
        "title": "TranslationBlocker"
      },
      "TranslationConfigurationRead": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "title": "Name"
          },
          "model": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "pattern": "^[a-zA-Z0-9._:-]+$",
            "title": "Model"
          },
          "reasoning_effort": {
            "type": "string",
            "maxLength": 20,
            "minLength": 1,
            "pattern": "^[a-z]+$",
            "title": "Reasoning Effort"
          },
          "instructions": {
            "type": "string",
            "title": "Instructions"
          },
          "swedish": {
            "$ref": "#/components/schemas/LanguageConfiguration"
          },
          "english": {
            "$ref": "#/components/schemas/LanguageConfiguration"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "field_types": {
            "items": {
              "type": "string"
            },
            "type": "array",
            "title": "Field Types"
          },
          "active": {
            "type": "boolean",
            "title": "Active",
            "default": false
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "name",
          "model",
          "reasoning_effort",
          "instructions",
          "swedish",
          "english",
          "id"
        ],
        "title": "TranslationConfigurationRead"
      },
      "TranslationConfigurationWrite": {
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "title": "Name"
          },
          "model": {
            "type": "string",
            "maxLength": 120,
            "minLength": 1,
            "pattern": "^[a-zA-Z0-9._:-]+$",
            "title": "Model"
          },
          "reasoning_effort": {
            "type": "string",
            "maxLength": 20,
            "minLength": 1,
            "pattern": "^[a-z]+$",
            "title": "Reasoning Effort"
          },
          "instructions": {
            "type": "string",
            "title": "Instructions"
          },
          "swedish": {
            "$ref": "#/components/schemas/LanguageConfiguration"
          },
          "english": {
            "$ref": "#/components/schemas/LanguageConfiguration"
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "name",
          "model",
          "reasoning_effort",
          "instructions",
          "swedish",
          "english"
        ],
        "title": "TranslationConfigurationWrite"
      },
      "TranslationMetadata": {
        "properties": {
          "locale": {
            "type": "string",
            "title": "Locale"
          }
        },
        "type": "object",
        "required": [
          "locale"
        ],
        "title": "TranslationMetadata"
      },
      "TranslationOwnerRead": {
        "properties": {
          "entity": {
            "type": "string",
            "title": "Entity"
          },
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "title": {
            "type": "string",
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
          "path": {
            "type": "string",
            "title": "Path"
          }
        },
        "type": "object",
        "required": [
          "entity",
          "id",
          "title",
          "hike_id",
          "path"
        ],
        "title": "TranslationOwnerRead"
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
      "VisibilityChange": {
        "properties": {
          "id": {
            "type": "string",
            "format": "uuid",
            "title": "Id"
          },
          "source_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source Id"
          },
          "visible": {
            "type": "boolean",
            "title": "Visible"
          },
          "was_cover": {
            "type": "boolean",
            "title": "Was Cover",
            "default": false
          },
          "was_featured": {
            "type": "boolean",
            "title": "Was Featured",
            "default": false
          }
        },
        "additionalProperties": false,
        "type": "object",
        "required": [
          "id",
          "visible"
        ],
        "title": "VisibilityChange"
      },
      "WandChange": {
        "properties": {
          "enabled": {
            "anyOf": [
              {
                "type": "boolean"
              },
              {
                "type": "null"
              }
            ],
            "title": "Enabled"
          },
          "source": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ],
            "title": "Source"
          },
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
          }
        },
        "type": "object",
        "title": "WandChange"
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
